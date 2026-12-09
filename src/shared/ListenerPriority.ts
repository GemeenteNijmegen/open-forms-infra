import { OpenFormsServiceConfiguration } from '../configuration/ConfigurationInterfaces';

/**
 * Rules for the priority of the rule of an Open Forms service on the listener of the shared load balancer.
 * Two rules with the same priority stop the deployment, so this is checked at synth with a clearer error.
 */
export class ListenerPriority {
  // Limits of an ALB listener rule.
  static readonly MIN = 1;
  static readonly MAX = 50000;

  /**
   * Throws a clear error for every priority that is out of range or used by more than one service.
   */
  static assertValidList(services: Pick<OpenFormsServiceConfiguration, 'id' | 'listenerPriority'>[]): void {
    for (const service of services) {
      const priority = service.listenerPriority;
      if (!Number.isInteger(priority) || priority < ListenerPriority.MIN || priority > ListenerPriority.MAX) {
        throw new Error(`Listener priority ${priority} of Open Forms service '${service.id}' must be a whole number from ${ListenerPriority.MIN} to ${ListenerPriority.MAX}.`);
      }
    }
    for (const priority of new Set(services.map(service => service.listenerPriority))) {
      const users = services.filter(service => service.listenerPriority === priority).map(service => service.id);
      if (users.length > 1) {
        throw new Error(`Listener priority ${priority} is used by more than one Open Forms service: ${users.join(', ')}.`);
      }
    }
  }
}
