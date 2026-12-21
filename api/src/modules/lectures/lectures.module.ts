import { Module } from '@nestjs/common';

import { StorageModule } from '../storage/storage.module.js';
import { SummaryModule } from '../summary/summary.module.js';
import { TranscriptionModule } from '../transcription/transcription.module.js';
import { LectureProcessingService } from './lecture-processing.service.js';
import { LecturesController } from './lectures.controller.js';
import { LecturesRepository } from './lectures.repository.js';
import { LecturesService } from './lectures.service.js';

@Module({
  imports: [StorageModule, TranscriptionModule, SummaryModule],
  controllers: [LecturesController],
  providers: [LecturesService, LecturesRepository, LectureProcessingService],
})
export class LecturesModule {}
