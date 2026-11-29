import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';

@Injectable()
export class CloudTasksGuard implements CanActivate {
  private readonly client = new OAuth2Client();

  async canActivate(context: ExecutionContext) {
    const token = context.switchToHttp().getRequest().headers.authorization?.replace('Bearer ', '');
    const ticket = await this.client
      .verifyIdToken({ idToken: token, audience: 'https://my-app.a.run.app/internal/tasks' })
      .catch(() => {
        throw new UnauthorizedException();
      });
    const claims = ticket.getPayload();
    return (
      claims?.email_verified === true && claims.email === 'tasks@my-project.iam.gserviceaccount.com'
    );
  }
}
