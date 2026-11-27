import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { TASKS_MODULE_OPTIONS } from './tasks.module-definition.js';
import type { TasksModuleOptions } from './tasks.options.js';

@Injectable()
export class OidcGuard implements CanActivate {
  private readonly logger = new Logger('Tasks');

  constructor(
    @Inject(TASKS_MODULE_OPTIONS) private readonly options: TasksModuleOptions,
    @Inject(OAuth2Client) private readonly verifier: OAuth2Client,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { auth, workerUrl } = this.options;
    if (!auth) {
      return true;
    }
    const request = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | undefined> }>();
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
    if (!token) {
      throw new UnauthorizedException('Missing bearer token');
    }

    let email: string | undefined;
    try {
      const ticket = await this.verifier.verifyIdToken({
        idToken: token,
        audience: auth.oidc.audience ?? workerUrl,
      });
      const claims = ticket.getPayload();
      email = claims?.email_verified ? claims.email : undefined;
    } catch (error) {
      this.logger.warn(
        `Rejected task request: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new UnauthorizedException('Invalid token');
    }

    const allowed = auth.oidc.allowedCallers ?? [auth.oidc.serviceAccountEmail];
    if (!email || !allowed.includes(email)) {
      this.logger.warn(`Rejected task request from ${email ?? 'an unverified caller'}`);
      throw new UnauthorizedException('Caller not allowed');
    }
    return true;
  }
}
