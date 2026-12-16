import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Wyłącza FirebaseAuthGuard dla endpointu (np. /health). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
