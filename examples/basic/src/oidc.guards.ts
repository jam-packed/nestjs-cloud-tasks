import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Type,
  UnauthorizedException,
} from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import { EMULATOR_HOST, TASKS_SERVICE_ACCOUNT } from './config';

function bearerToken(context: ExecutionContext): string {
  const { authorization } = context.switchToHttp().getRequest().headers;
  const token = /^Bearer (.+)$/.exec(authorization ?? '')?.[1];
  if (!token) throw new UnauthorizedException('Missing OIDC token');
  return token;
}

function assertAllowedCaller(email: unknown, emailVerified: unknown): void {
  if (email !== TASKS_SERVICE_ACCOUNT || emailVerified !== true) {
    throw new UnauthorizedException('Caller not allowed');
  }
}

function googleOidcGuard(audience: string): Type<CanActivate> {
  const client = new OAuth2Client();

  @Injectable()
  class GoogleOidcGuard implements CanActivate {
    async canActivate(context: ExecutionContext): Promise<boolean> {
      const ticket = await client
        .verifyIdToken({ idToken: bearerToken(context), audience })
        .catch(() => {
          throw new UnauthorizedException('Invalid OIDC token');
        });
      const claims = ticket.getPayload();
      assertAllowedCaller(claims?.email, claims?.email_verified);
      return true;
    }
  }
  return GoogleOidcGuard;
}

// The emulator publishes its key with the invalid alg "RSA256" (should be RS256), so jose finds no matching key.
async function emulatorJwks() {
  const set = (await (await fetch('http://localhost:8980/jwks')).json()) as JSONWebKeySet;
  return createLocalJWKSet({ keys: set.keys.map((key) => ({ ...key, alg: 'RS256' })) });
}
let jwks: ReturnType<typeof createLocalJWKSet> | undefined;

function emulatorOidcGuard(audience: string): Type<CanActivate> {
  @Injectable()
  class EmulatorOidcGuard implements CanActivate {
    async canActivate(context: ExecutionContext): Promise<boolean> {
      jwks ??= await emulatorJwks();
      const { payload } = await jwtVerify(bearerToken(context), jwks, {
        issuer: 'http://localhost:8980',
        audience,
      }).catch(() => {
        throw new UnauthorizedException('Invalid OIDC token');
      });
      assertAllowedCaller(payload.email, payload.email_verified);
      return true;
    }
  }
  return EmulatorOidcGuard;
}

export const oidcGuard = (audience: string) =>
  EMULATOR_HOST ? emulatorOidcGuard(audience) : googleOidcGuard(audience);
