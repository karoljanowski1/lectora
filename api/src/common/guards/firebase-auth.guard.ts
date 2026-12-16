import {
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { FIREBASE_AUTH, type FirebaseAuth } from '../firebase/firebase.module.js';
import type { AuthUser } from '../types/auth-user.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';

/** Globalny guard: wymaga nagłówka `Authorization: Bearer <Firebase ID token>` (decyzja 010). */
@Injectable()
export class FirebaseAuthGuard implements CanActivate {
  private readonly logger = new Logger(FirebaseAuthGuard.name);

  constructor(
    private readonly reflector: Reflector,
    @Inject(FIREBASE_AUTH) private readonly firebaseAuth: FirebaseAuth,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException();
    }

    try {
      const decoded = await this.firebaseAuth.verifyIdToken(token);
      request.user = { uid: decoded.uid, email: decoded.email ?? null };
      return true;
    } catch (error) {
      this.logger.warn(`Odrzucony ID token: ${(error as Error).message}`);
      throw new UnauthorizedException();
    }
  }
}
