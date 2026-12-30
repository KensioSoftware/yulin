# Simulated Athena implementation

This directory contains the simulated Athena implementation. Workgroups and named queries are
deployable from a template and readable through the SDK, and a query runs through its states over
data a test seeded into simulated S3.

A query is answered one of two ways. A test declares what it answers with and the simulation matches
that declaration on the query text, the way simulated Bedrock answers a prompt and simulated
Rekognition answers an image, all three through `SimDeclaredResultRules`. Or the query engine reads
the objects a test seeded into simulated S3 and answers the statement under SQLite.

The engine was the second answer to a question this service originally settled the other way.
Writing a query engine over Parquet and JSON objects in S3 was sized at four to seven thousand lines
and ruled out. Handing the SQL to `node-sql-parser` and the rows to `node:sqlite` came to a tenth of
that, and it answers roughly nineteen queries in twenty of the shapes a test writes. The spike that
measured it is on `#1004`.

What the declarations give is still worth having on its own. The lifecycle a client polls is real,
the bytes-scanned cutoff refuses a query for real, the tables a query names are looked for in the
Data Catalog, and a result set really is written to the workgroup's output location. The divergence
to be honest about is that simulated Athena accepts a query real Athena would reject.
`docs/services/athena/README.md` says so in its Limitations list.

## Entry points

- `sim-athena.ts` is the service facade for one account/region scope.
- `index.ts` exports the public Athena simulator API for `@kensio/yulin/athena`.

`SimAthena` is state and delegation. Its two stores are `SimAthenaWorkGroupStore` and
`SimAthenaNamedQueryStore`, and every command handler is wired in `command/sim-athena-commands.ts`
so the facade stays out of it.

Reads are held apart from writes for each resource, making four handlers. The two have different
collaborators. A write needs the clock and the rules about what may change, and a read
needs the shape a response comes back in. Each rule a write applies then sits in a file of its own
beside the handler, `sim-athena-work-group-creation.ts`, `-update.ts` and `-deletion.ts`. A create,
an update and a delete share only the workgroup they name.

The service is self-contained, and `SimAwsSelfContainedServiceBuilder` builds it for that reason. It
holds the same scope's simulated S3 to write a result into, and the same scope's simulated Glue to
resolve a table name against. Both are services in the scope Athena already belongs to.

## The primary workgroup

Every scope is constructed holding `primary`, which real Athena makes with the account. That is what
lets `CreateNamedQuery` and `ListNamedQueries` work before a workgroup is created, and it is why
`SimAthena`'s constructor puts one in the store before wiring the commands.

## Two stores, keyed differently

A workgroup is keyed by name, because that is what every command names one by. A named query is
keyed by id, because Athena lets two named queries share a name and hands back a generated id from
`CreateNamedQuery`. `inWorkGroup` is how a listing finds one. A named query against a workgroup that
is absent is refused for the same reason, since storing it would leave it unreachable.

## Configuration is held immutably

`SimAthenaWorkGroup` and `SimAthenaWorkGroupConfiguration` are replaced on every change. A workgroup
a caller is already holding then stays as it was. `UpdateWorkGroup` merges field by field, as real
Athena does, and each clearable field has its own removal flag. The merge lives on the configuration
itself, keeping the update rules next to the fields they are about.

`SimAthenaResultConfiguration.isEmpty` handles the update that removed everything. A workgroup left
with no results location reports no result configuration at all.

## How a query runs

`execution/` holds the one thing here that changes over time. `SimAthenaQueryExecution` is mutable
for that reason, where every other resource in this service is replaced rather than mutated.

`SimAthenaQueryRunner` moves it. Reaching `RUNNING` is one background task and finishing is another,
scheduled from inside the first. That is what makes each state visible to a caller polling
`GetQueryExecution`, since one lifecycle in a single task would be over before the first poll. Both
tasks check whether the execution has already settled, so a query somebody stopped in between is
left where it is.

`result/` holds the declarations. `SimAthenaQueryResults` wraps `SimDeclaredResultRules` with query
text as the leading key and workgroup name as the trailing one, which puts the specific tier first
the way Bedrock puts prompt before model. `SimAthenaResolvedResult` fills in what a declaration left
out, and it is the only place that knows how.

`sim-athena-scanned-bytes.ts` measures what a query reads. It lists every prefix the plan came to
through simulated S3, sums the object sizes, and counts a key reached twice once. An absent Bucket
scans nothing. Every other listing failure raises, and that is how a caller refused by IAM fails the
query.

That split is the point of the file. A table whose Bucket is absent from the simulation is ordinary
in a test, and refusing it would fail every query written before anything was measured. A caller
refused permission on the data is the behaviour the measurement exists to expose.

The cutoff is checked in the runner against that figure, or against a declaration where a test wrote
one down. `SimAthenaResolvedResult.declaredBytesScanned` is what tells a declared zero from an
absent one. That is the whole of the cost guardrail, and it is enforced whether or not the
engine answers the query.

`table/` reads the tables a query names. `sim-athena-sql-tokens.ts` tokenises and stops there, and
`sim-athena-table-references.ts` walks those tokens looking only at what follows `FROM`, `JOIN` and a
comma inside a FROM clause. Everything it does is conservative. A statement it cannot follow is
reported unreadable and nothing is resolved for one, because refusing a query real Athena would run
costs more than the check returns.

Three things in that scanner are there for a reason a reader would otherwise undo. Parentheses carry
a flag saying whether the word before them was a function name. That keeps `EXTRACT(hour FROM ts)`
from naming a table called `ts`. The depths currently inside a FROM clause are held as a set, one
entry per bracket level, and a subquery's own FROM then leaves the outer one standing. A name written
`x AS (` is taken as a common table expression, since nothing else in a statement this scans puts a
bracket straight after `AS`.

`simAthenaFoldedName` folds the database and table names a query holds before the catalog is asked
for them. Athena lower cases the names when it executes a query, and it does that to a quoted
identifier as well. The tokeniser keeps a quoted identifier's case because quoting says what
characters a name may hold, and resolution is where that case stops counting.

`table/sim-athena-registered-partitions.ts` reads the partitions the Data Catalog holds against a
table into those same prefixes, one per partition, each taken from the partition's own storage
descriptor location. A partition with none falls back to the Hive layout under the table's location.
`simAthenaTablePartitions` decides between the two. Projection wins where a table carries both, the
way real Athena stops reading the catalog's partitions once `projection.enabled` is true.

`projection/` expands a table's partition projection into the S3 prefixes its partitions sit under.
`sim-athena-projection-parameters.ts` reads the `projection.*` keys off the Glue table, and every
partition key needs a type once projection is on, since Athena has no other way to know what a
column's values are. `sim-athena-projection-values.ts` turns one column into its values, and
`sim-athena-projection-location.ts` crosses those values into prefixes through
`storage.location.template`, falling back to the Hive layout under the table's own location.

Two decisions in there are worth knowing. A date bound is validated by writing it back out in its
own format and comparing, because `Date.UTC` rolls a thirteenth month into the next January rather
than refusing it. And a projection is capped at 20,000 partitions, which turns a runaway range into
a named failure instead of a test that hangs.

`sim-athena-partition-filters.ts` reads the `WHERE` clause for `column = 'value'`,
`column IN (...)` and ranges. `sim-athena-filtering-positions.ts` marks the tokens in a `WHERE` or `ON`
clause, outside every `CASE` and every function's arguments, and only those are read. A comparison
in the select list picks a value out of each row and leaves every row in. A subquery inside a
function's arguments or the select list is skipped too. A value under one arm of an `OR` constrains
nothing on its own, so `sim-athena-disjunctive-positions.ts` marks every token inside the brackets
around an `OR` (the whole `SELECT`, where no brackets enclose it) and the filters skip those. A
filter beside the brackets still narrows. Failing to read a filter is always safe here, because it
leaves every projected partition in.

`sim-athena-standing-term.ts` turns down a comparison used as an operand, as in `(day = 'a') = false`
or `day = 'a' || 'b'`. It looks no further out than the comparison's own `SELECT`. The `WHERE` of a
subquery decides what the subquery reads whatever its answer is compared to.

`sim-athena-outer-joins.ts` gives each token in the `ON` of an outer join the span of tokens whose
reads it can narrow. The join answers with every row of the side it keeps, and a term there narrows
the other side alone. A `FULL JOIN` keeps both sides and gets an empty span.

`sim-athena-compared-range.ts` reads `BETWEEN` and the four inequalities against string literals. A
range is held to stricter rules than a value, because queries put ranges on columns that share a
partition key's name.

- It narrows a `string` or `varchar` key only. Other types order their values another way.
- It counts in a `WHERE` alone.
- It narrows the reads directly in its own `SELECT`.

`sim-athena-query-blocks.ts` assigns each token to the `SELECT` it belongs to. A filter constrains
the reads in its own `SELECT`. An equality or an `IN` also constrains the reads inside a subquery in
that `SELECT`'s `FROM`, where the subquery passes the column through. `sim-athena-passed-columns.ts` decides that from the select list.
A filter around `SELECT visitor, min(day) AS day FROM t GROUP BY visitor` needs every day read first,
and so does one around a `LIMIT` or a window function, where each row depends on the others. A table
read more than once (a subquery, a `UNION` or a common table expression) reads the union of what
each read asks for, and one read with no filter on a column reads every value of it.

`sim-athena-table-resolution.ts` turns those names into a refusal. It skips a query against a
catalog other than `awsdatacatalog`, and it skips everything while the Data Catalog holds no
database at all. A simulation where nothing created a database is one where nothing asked for a
table to be looked for, and every test written before this existed stays working because of it.

`SimAthenaResultWriter` writes the CSV through simulated S3 under the caller that started the query,
because Athena writes a result under the identity that asked for it. Simulated Firehose does the
same shape of thing under its delivery stream's role. A write that fails leaves the execution
`FAILED` rather than raising at a caller who was answered long ago and has gone away to poll.

## The query engine

`engine/` holds it. `SimAthenaQueryEngine` is the whole of the public surface. A query it cannot run is turned down,
and the declared result answers instead.

Four decisions shape the rest of the directory.

**It is opt-in.** A project holding `node-sql-parser` for a reason of its own would otherwise find
simulated Athena answering differently from the version before it. `enable()` loads the parser there and then. A project without
the package finds out at the line that asked for the engine.

**The parser is an optional peer dependency.** It materialises 88MB in the pnpm store, and most
users will never run a query. `sim-athena-parser-module.ts` loads it by a deep path,
`node-sql-parser/build/athena.js`, which pulls one grammar at 192KB out of the twenty published. The
specifier is held in a variable so that building this repository never turns the dependency into a
required one, and a failure to resolve it is reported as something to go and add.
`scripts/mts/verify-pack.mts` installs every declared peer into a throwaway consumer. The
`package.json` entries had to land in the same change as the import.

**Everything that can fail, turns the query down.** A statement the Athena grammar refuses, a table
in a format there is no reader for, an object the caller cannot open and a statement SQLite will not
run all end with no result and the declared result answering. `sim-athena-engine-run.ts` is where
that catch sits.

**A statement Athena refuses fails the query, strict or not.** This is one of the outcomes that
skip the fallback, and `sim-athena-rejected-statement.ts` holds it. The others are a function shim
refusing a value, a call to a function the engine has no shim for, and an error SQLite raises while
it reads rows (all below). A turn-down says the engine reached its limits, and a declaration is a fair answer
to that. A rejection says the statement is SQL the service would have refused, and falling back
would leave the test green on a query that fails against AWS. The engine has to be on for any of
this, so a project that never enables it sees no change.

The shape it catches is an `ORDER BY` aggregate over an output alias that is itself an aggregate.
`SELECT sku, coalesce(sum(qty), 0) AS qty ... ORDER BY sum(qty) DESC` is the statement that reached
production. Trino resolves the bare `qty` against the select list before the table. It reads as
`sum(<the aggregate>)`, and Athena answers `COLUMN_NOT_FOUND: Invalid reference to output projection
attribute from ORDER BY aggregation`. SQLite resolves the same name against the table column, runs
it, and orders correctly. `ORDER BY qty DESC` is the form Athena takes, and it is what the engine
leaves alone, along with `ORDER BY sum(revenue_total)` beside `sum(revenue_total) AS revenue`, where
the two names differ and nothing shadows.

Trino and SQLite part company over name resolution in more places than this one. The shape above is
the one seen reaching production, and the file is where the next one goes.

### The seam

`sim-athena-query-answer.ts` is the chain. A declaration written against one exact query text wins,
then the engine, then the declarations again for the workgroup tier and the default. A declared
`failsWith` is the exception and wins from any tier, because it is a statement about the query
rather than about its rows. `simAthenaPlanQuery` reads it before anything is planned or measured. That ordering
is what keeps every test written before the engine existed working, and what gives a test an escape
hatch for one statement the engine gets wrong.

`SimDeclaredResultRules` had to learn to report a miss for it. `resultFor` always answered by
falling back to the default, and `declaredFor` answers with `undefined` where every tier missed.
Asking it for the leading key alone is what isolates the exact-query tier.

`SimAthenaQueryExecution.answeredBy` records which of the two answered. Real Athena has no such
field. It is a simulator accessor, read off `queryExecutions()`.

### Reading the data

`sim-athena-record-reader.ts` picks a reader off the SerDe class name in the table's storage
descriptor. A table declaring Parquet lands in the same place as a table whose SerDe is absent.
Guessing would answer a Parquet query with nonsense.

`sim-athena-object-codec.ts` decompresses an object by the extension its key ends with, before a
reader sees the bytes. Athena keys this on the extension too. Sniffing the magic number instead
would read an object real Athena skips. `.gz`, `.zst` and `.deflate` are what Node's zlib covers,
and an extension naming any other codec raises. The engine falls back to the declaration on that,
because the alternative is a query succeeding with no rows.

`sim-athena-json-records.ts` lays the OpenX SerDe's `mapping.<column>` parameters over each record
before a column is looked up. A CloudFront access log table is what needs them. Its records are
keyed `cs(Referer)` and `timestamp(ms)`, and an Athena column name holds letters, digits and
underscores. Only the OpenX class name takes the mappings. `case.insensitive` says whether a mapped
key matches a record's key as written or with the case folded.

`sim-athena-delimited-records.ts` reads a character at a time. A quoted CSV field carries both the
delimiter and the line ending often enough to matter. An empty field reads as null, along with
Hive's `\N`. Delimited text cannot tell an empty string from an absent value, and a numeric column
is better served by the null than by text SQLite cannot convert.

Partition values travel with the prefix. `simAthenaTablePartitions` used to answer with prefixes and
now answers with a prefix and the values that produced it, because a `storage.location.template` can put a
partition value nowhere in the key path. Reading the values back off the key would lose them for
exactly the tables a template exists to serve. A table with no projection falls
back to the Hive style `key=value` segments of the object's own key.

### The database

`sim-athena-sqlite-database.ts` builds one in-memory database per query. Each Glue database is
attached as a SQLite schema of the same name, and `rainlytics.access_logs` in the statement resolves
as it stands. SQLite refuses to reach across attached schemas from a view. A table the query context
lets a statement name unqualified is created twice.

Two settings keep an answer the same as Athena's, and both were found by measurement. `PRAGMA case_sensitive_like = ON` closes a filter that quietly takes in rows Athena
excludes. Emitting `ASC NULLS LAST` closes a sort that comes back in a different order. Each of them
was a query that succeeded and answered differently, which is the worst failure available here.

`node:sqlite` prints an `ExperimentalWarning` on the first import under Node 24.
`sim-athena-sqlite-module.ts` swaps the process warning listeners around that import and puts them
back a tick later, because `process.emitWarning` defers delivery and restoring synchronously misses
it. A project that installed a warning listener of its own keeps it, along with every other warning
it would have printed.

### The function library

`sim-athena-shims.ts` installs every Trino function the engine carries, one file per family. The
list grows as a query in a real test reaches for something absent from it, rather than by working
through the Trino reference.

Four rules shape what goes in.

**A shim that cannot answer faithfully raises, and the query fails.** `simAthenaScalarShim` wraps
whatever a shim throws in a `SimAthenaShimRefusal`, and `simAthenaEngineRun` fails the query on one
whether or not the engine is strict. A null would be a wrong answer wearing the shape of a right
one. Falling back is no better, since a query with no declaration of its own answers from the
default, which is usually no rows at all. `date_add` with an unknown unit, `slice` starting at zero
and `array_join` over objects all take that route. A declaration written against the exact query
still answers it.

**A cast to `DATE` or `TIMESTAMP` goes to a shim.** SQLite gives both types numeric affinity, so
its own `CAST('2026-08-15' AS DATE)` answers `2026`. `sim-athena-cast-rewrite.ts` hands every such
cast in the tree to `sim_athena_cast_date` or `sim_athena_cast_timestamp`, and a one-argument
`date(x)` goes to the first of them as well. The rewrite tells the shim whether the value is text,
from a string literal or a column the catalog declares as text. Text is held to the formats Trino's
cast from `varchar` takes (`sim-athena-cast-text.ts`). Anything else is taken to be a date or a
timestamp already, since the engine has no types for what a function answers with. Casts to other
types are left to SQLite.

**A function SQLite already gets right is left alone.** `substr` and `format` both count from one
and take the same format specifiers, and registering a name shadows the built-in, so a shim there
would replace something that works. `json_extract` is the other way round: SQLite's unwraps a
string where Trino answers with JSON, so that one is shadowed on purpose.

**A function taking a lambda is left absent on purpose.** `filter` and its neighbours emit a `->`
that SQLite reads as its own JSON operator. Registering the name would leave the lambda to be read
as that operator and answer something. Leaving it absent fails the query.

**A function with no shim fails the query.** SQLite refuses a call to a function it has no
definition for as the statement is prepared, with `no such function: <name>`.
`sim-athena-statement-failure.ts` turns that one message into a `FUNCTION_NOT_FOUND` reason naming
the function, the way Athena words it. Every other refusal at preparation (a missing column, say)
still turns the query down. An error SQLite raises while stepping through rows fails the query as
well. That statement was taken on and could not be evaluated. A missing function used to turn the
query down, and in a report built from a `UNION ALL` it emptied every half without a word.

`sim-athena-binary-shims.ts` holds the hashing functions and the encodings that carry bytes in and
out of them. A `varbinary` lives in SQLite as a blob. A digest travels as bytes, and two rows
carrying the same digest count as one value. Node has every digest apart from xxHash64 and
MurmurHash3, and `sim-athena-xxhash64.ts` and `sim-athena-murmur3.ts` write those two out. Both are
checked against published vectors and against the worked example in Trino's own documentation.

`sim-athena-count-distinct.ts` works on the statement text before `astify` reads it. The parser's
Athena grammar takes a column after `DISTINCT` and refuses anything else, and
`count(DISTINCT concat(a, b))` never gets that far. The rewrite turns that call into
`count_distinct(...)`, registered by `sim-athena-aggregate-shims.ts`. A plain column is left alone (SQLite counts one natively), and a call written inside a
string literal is left alone as well.

`sim-athena-timestamp-text.ts` is what keeps a timestamp's shape. A value arrives as text and has
to leave as text written the same way, so an instant is rendered back through the value it came
from. A value carrying a numeric UTC offset is refused for the same reason. Rendering
the answer back into that offset is easy to get wrong and hard to notice.

`sim-athena-clock-shims.ts` takes the execution's `submittedAt`, which is threaded from
`SimAthenaQueryRunner` through the answer chain to the database. `current_timestamp` reading the
host clock would make a frozen-clock test answer differently on every run.

### Flattening with UNNEST

`sim-athena-unnest-rewrite.ts` turns one `UNNEST` into a `json_each`. The rewrite happens on the
tree between `astify` and `sqlify`, because `sqlify` writes the `UNNEST` back out unchanged and
SQLite has no such clause.

Three things made this more than a substitution.

The parser's Athena grammar refuses `WITH ORDINALITY` outright, so
`sim-athena-sql-rewrites.ts` takes those two words out before parsing and reports that they were
there. Nothing else in Trino spells them, which is what makes a plain text removal safe.

The alias names columns that `json_each` calls something else. An array's element is its `value`, a
map's entry is a `key` beside a `value`, and a position is `key + 1`, since `json_each` counts an
array from zero and Athena counts from one. `sim-athena-unnest-columns.ts` points every reference
at the right one and keeps the name the statement wrote, so the result set reports `tag` rather
than `value`. Every match is collected before any of them is rewritten, because reading a position
writes a `key` into the tree and a walk still running would find it.

Only the Glue schema says whether a column holds an array or a map, so `sim-athena-unnest-source.ts`
resolves the `FROM` aliases back to catalog tables to read the type. A column the schema calls
anything else falls back. That keeps a scalar from being read as a collection.

### Reading the answer back

`sim-athena-engine-result.ts` reads rows as arrays through `setReturnArrays`, since a statement is
free to answer with two columns of one name and an object would keep one of them.

`sim-athena-result-columns.ts` types them. SQLite reports the origin table and column for anything
traced back to a table, and that is what makes a boolean read as `true` and `false`. A computed
column has no origin. Its type is read off the first value the column answered with.

SQLite has no boolean, and a comparison or `starts_with` answers `1` or `0` there.
`sim-athena-boolean-columns.ts` reads off the syntax tree which select items answer a boolean,
alongside the scales `round` keeps, and those columns report `boolean`. Only the expression at the
top of each item is read.

An expression nobody named is called `_col0` upward, the way Athena calls one. SQLite names it after
the expression text instead, and a name that could not have been written as an identifier is how
that is told apart from an alias a statement chose.

## The CloudFormation layer

`cfn/` follows the shape the other services use. `SimAthenaCfnResourceFactory` dispatches on the
resource type name without its prefix, the form the CloudFormation engine passes in. Both creators
go through the ordinary SDK commands, so a workgroup a template deployed is the same thing an SDK
caller would have got, down to the refusals.

`sim-cfn-athena-resource-error.ts` is why a refusal fails the Resource. Sim CloudFormation reads an
error saying a Resource is unsupported as one to record and step over, and a stepped-over workgroup
would leave the stack looking deployed with its cost guardrail never configured.

Property handling splits the other way. `SimCfnAthenaWorkGroupPropertyRules` records anything the
simulation has no answer for on the Resource's `ignoredProperties` and lets the workgroup deploy
without it. A template carrying an execution role or a tag still gets its cutoff. Refusals are kept
for a property of the wrong type and for a resource the simulation could not create.

`sim-cfn-athena-property-values.ts` reads nested values. It takes a numeric or `"true"`/`"false"`
string as well as the real type, because a template parameter arrives as a string even where the
property it feeds is a number.

The `Ref` and `Fn::GetAtt` adapters live under
`src/service/cloudformation/resource/cfn/athena/`, beside the other services' adapters, as the
engine's own convention has them.
