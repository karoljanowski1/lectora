import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post } from '@nestjs/common';

import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../../common/types/auth-user.js';
import {
  createLectureSchema,
  lectureIdSchema,
  updateLectureSchema,
  type CreateLecture,
  type UpdateLecture,
} from './lectures.schemas.js';
import { LecturesService } from './lectures.service.js';

/** Wszystkie trasy wymagają zalogowania (globalny FirebaseAuthGuard). */
@Controller('lectures')
export class LecturesController {
  constructor(private readonly lectures: LecturesService) {}

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createLectureSchema }) body: CreateLecture,
    @Headers('origin') origin?: string,
  ) {
    return this.lectures.create(user.uid, body, origin);
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.lectures.list(user.uid);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', { schema: lectureIdSchema }) id: string) {
    return this.lectures.get(user.uid, id);
  }

  @Get(':id/audio-url')
  audioUrl(@CurrentUser() user: AuthUser, @Param('id', { schema: lectureIdSchema }) id: string) {
    return this.lectures.getAudioUrl(user.uid, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: lectureIdSchema }) id: string,
    @Body({ schema: updateLectureSchema }) body: UpdateLecture,
  ) {
    return this.lectures.update(user.uid, id, body);
  }

  @Post(':id/refresh')
  @HttpCode(200)
  refresh(@CurrentUser() user: AuthUser, @Param('id', { schema: lectureIdSchema }) id: string) {
    return this.lectures.refresh(user.uid, id);
  }

  @Post(':id/retry')
  @HttpCode(200)
  retry(@CurrentUser() user: AuthUser, @Param('id', { schema: lectureIdSchema }) id: string) {
    return this.lectures.retry(user.uid, id);
  }

  @Get(':id/transcript')
  transcript(@CurrentUser() user: AuthUser, @Param('id', { schema: lectureIdSchema }) id: string) {
    return this.lectures.getTranscript(user.uid, id);
  }

  @Post(':id/retranscribe')
  @HttpCode(200)
  retranscribe(@CurrentUser() user: AuthUser, @Param('id', { schema: lectureIdSchema }) id: string) {
    return this.lectures.retranscribe(user.uid, id);
  }

  @Get(':id/summary')
  summary(@CurrentUser() user: AuthUser, @Param('id', { schema: lectureIdSchema }) id: string) {
    return this.lectures.getSummary(user.uid, id);
  }

  @Post(':id/upload-complete')
  @HttpCode(200)
  completeUpload(@CurrentUser() user: AuthUser, @Param('id', { schema: lectureIdSchema }) id: string) {
    return this.lectures.completeUpload(user.uid, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', { schema: lectureIdSchema }) id: string) {
    await this.lectures.remove(user.uid, id);
  }
}
