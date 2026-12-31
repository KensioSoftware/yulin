import type { BackgroundScheduler } from "../../../util/background/background.js";
import type { SimEcsTask } from "../task/sim-ecs-task.js";
import type { SimEcsEventBus } from "./sim-ecs-event-bus.js";

interface SimEcsTaskEventsProperties {
  readonly bus: SimEcsEventBus;
  readonly background: BackgroundScheduler;
}

/**
 * Sends an `ECS Task State Change` event each time a simulated task changes.
 *
 * https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_task_events.html
 */
export class SimEcsTaskEvents {
  private readonly bus: SimEcsEventBus;
  private readonly background: BackgroundScheduler;
  #isClosed = false;

  constructor(properties: SimEcsTaskEventsProperties) {
    this.bus = properties.bus;
    this.background = properties.background;
  }

  /**
   * Send nothing more.
   *
   * Closing an environment stops the tasks still running in it, and nothing is
   * left to hear about them.
   */
  close(): void {
    this.#isClosed = true;
  }

  /**
   * Report a task as it stands now.
   *
   * The task is read here and the event is sent on background work, so each
   * event has the state the task was in at the time.
   */
  report(task: SimEcsTask, version: number): void {
    if (this.#isClosed) {
      return;
    }

    const time = this.background.now();
    const { tags: _tags, ...detail } = task.toOutput();

    this.background.schedule(async () => {
      await this.bus.send({
        detailType: "ECS Task State Change",
        resources: [task.taskArn],
        time,
        detail: { ...detail, version, updatedAt: time },
      });
    });
  }
}
