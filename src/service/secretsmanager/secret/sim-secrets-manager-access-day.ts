/**
 * The day an instant falls in, which is as precisely as Secrets Manager
 * reports when a secret was last read.
 */
export function simSecretsManagerAccessDay(instant: Date): Date {
  return new Date(
    Date.UTC(
      instant.getUTCFullYear(),
      instant.getUTCMonth(),
      instant.getUTCDate(),
    ),
  );
}
