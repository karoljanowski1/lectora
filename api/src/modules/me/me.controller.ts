import { Controller, Get } from '@nestjs/common';

import type { AuthUser } from '../../common/types/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';

@Controller('me')
export class MeController {
  @Get()
  me(@CurrentUser() user: AuthUser): AuthUser {
    return { uid: user.uid, email: user.email };
  }
}
