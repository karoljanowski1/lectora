import { Module } from '@nestjs/common';

import { StorageModule } from '../storage/storage.module.js';
import { AudioSplitterService } from './audio-splitter.service.js';
import { TranscriptionService } from './transcription.service.js';

@Module({
  imports: [StorageModule],
  providers: [TranscriptionService, AudioSplitterService],
  exports: [TranscriptionService, AudioSplitterService],
})
export class TranscriptionModule {}
