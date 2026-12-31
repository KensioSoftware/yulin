import {
  type BackgroundScheduler,
  BackgroundTasks,
} from "../../util/background/background.js";
import type { SimAwsAccountRegionScope } from "../aws/sim-aws-account-region-scope.js";
import { SimAwsMessageLog } from "../aws/message/sim-aws-message-log.js";
import { simAwsAccountRegionScopeFactory } from "../aws/sim-aws-account-region-scope.factory.js";
import type { SimIamInterServiceAuthZ } from "../iam/authorize/sim-iam-inter-service-auth-z.js";
import { simIamInRegion } from "../iam/authorize/sim-iam-region-auth-z.js";
import { simSesTagConditionIam } from "./identity/sim-ses-resource-tags.js";
import { SimSesAccount } from "./account/sim-ses-account.js";
import { SimSesAccountCommands } from "./command/account/sim-ses-account-commands.js";
import { SimSesAuthorizer } from "./command/authorize/sim-ses-authorizer.js";
import { SimSesConfigurationSetCommands } from "./command/configuration-set/sim-ses-configuration-set-commands.js";
import { SimSesIdentityCommands } from "./command/identity/sim-ses-identity-commands.js";
import { SimSesConfigurationSetCheck } from "./command/send/sim-ses-configuration-set-check.js";
import { SimSesContentReader } from "./command/send/sim-ses-content.js";
import { SimSesSendEmail } from "./command/send/sim-ses-send-email.js";
import { SimSesServiceSend } from "./command/send/sim-ses-service-send.js";
import { SimSesSuppressionCheck } from "./command/send/sim-ses-suppression-check.js";
import { SimSesVerifiedIdentityCheck } from "./command/send/sim-ses-verified-identities.js";
import { SimSesSuppressionCommands } from "./command/suppression/sim-ses-suppression-commands.js";
import { SimSesSuppressionList } from "./suppression/sim-ses-suppression-list.js";
import { SimSesRenderingFailures } from "./email/sim-ses-rendering-failures.js";
import { SimSesSentEmailStore } from "./email/sim-ses-sent-email-store.js";
import { SimSesFeedbackRecorder } from "./feedback/sim-ses-feedback-recorder.js";
import { SimSesConfigurationSetStore } from "./configuration-set/sim-ses-configuration-set-store.js";
import { SimSesIdentityStore } from "./identity/sim-ses-identity-store.js";
import { SimSesTemplateCommands } from "./command/template/sim-ses-template-commands.js";
import { SimSesTemplateStore } from "./template/sim-ses-template-store.js";

export interface SimSesV2Properties {
  readonly accountRegionScope?: SimAwsAccountRegionScope;
  readonly iam?: SimIamInterServiceAuthZ;
  readonly background?: BackgroundScheduler;

  /**
   * Where each accepted message is announced, for a serving layer to print.
   */
  readonly messageLog?: SimAwsMessageLog;
}

/**
 * The collaborators one simulated SES scope is built from.
 *
 * Held apart from SimSesV2 for the same reason simulated CloudWatch Logs holds
 * its own: the facade is one method per SDK Command and grows by one with
 * every operation added, so the wiring deciding what those methods delegate to
 * needs somewhere it is not competing for room with them.
 */
export class SimSesCommands {
  readonly identities: SimSesIdentityStore;
  readonly templates: SimSesTemplateStore;
  readonly configurationSets: SimSesConfigurationSetStore;
  readonly sent: SimSesSentEmailStore;
  readonly renderingFailures = new SimSesRenderingFailures();
  readonly account: SimSesAccount;
  readonly suppression: SimSesSuppressionList;
  readonly identityCommands: SimSesIdentityCommands;
  readonly templateCommands: SimSesTemplateCommands;
  readonly configurationSetCommands: SimSesConfigurationSetCommands;
  readonly sendEmail: SimSesSendEmail;
  readonly feedback: SimSesFeedbackRecorder;

  /**
   * The way another simulated service reaches this SES, which is the send
   * without the IAM authorization a caller's request goes through.
   */
  readonly serviceSend: SimSesServiceSend;
  readonly accountCommands: SimSesAccountCommands;
  readonly suppressionCommands: SimSesSuppressionCommands;
  readonly background: BackgroundScheduler;

  constructor(properties: SimSesV2Properties = {}) {
    const {
      accountRegionScope = simAwsAccountRegionScopeFactory.make(),
      background = new BackgroundTasks(),
      messageLog = new SimAwsMessageLog(),
    } = properties;

    const identities = new SimSesIdentityStore({ accountRegionScope });
    const iam = simSesTagConditionIam(
      simIamInRegion(properties.iam, accountRegionScope.regionName),
      identities,
    );

    const authorizer = new SimSesAuthorizer({ iam, accountRegionScope });
    const templates = new SimSesTemplateStore({ accountRegionScope });
    const configurationSets = new SimSesConfigurationSetStore({
      accountRegionScope,
    });
    const sent = new SimSesSentEmailStore({ messageLog });
    const account = new SimSesAccount();
    const suppression = new SimSesSuppressionList();

    this.background = background;
    this.identities = identities;
    this.templates = templates;
    this.configurationSets = configurationSets;
    this.sent = sent;
    this.account = account;
    this.suppression = suppression;
    this.identityCommands = new SimSesIdentityCommands({
      identities,
      authorizer,
      clock: background,
    });
    this.templateCommands = new SimSesTemplateCommands({
      templates,
      authorizer,
      clock: background,
    });
    this.configurationSetCommands = new SimSesConfigurationSetCommands({
      configurationSets,
      authorizer,
    });

    const identityCheck = new SimSesVerifiedIdentityCheck({
      identities,
      account,
      accountRegionScope,
    });

    const suppressionCheck = new SimSesSuppressionCheck({
      suppression,
      account,
    });

    const configurationSetCheck = new SimSesConfigurationSetCheck({
      identities,
      configurationSets,
    });

    this.sendEmail = new SimSesSendEmail({
      identities,
      content: new SimSesContentReader({ templates }),
      sent,
      renderingFailures: this.renderingFailures,
      identityCheck,
      configurationSetCheck,
      suppressionCheck,
      authorizer,
      clock: background,
    });
    this.feedback = new SimSesFeedbackRecorder({
      sent,
      configurationSets,
      account,
      suppression,
      clock: background,
    });
    this.serviceSend = new SimSesServiceSend({
      sent,
      identityCheck,
      configurationSetCheck,
      suppressionCheck,
      clock: background,
    });
    this.accountCommands = new SimSesAccountCommands({
      account,
      sent,
      authorizer,
      clock: background,
    });
    this.suppressionCommands = new SimSesSuppressionCommands({
      suppression,
      authorizer,
      clock: background,
    });
  }
}
