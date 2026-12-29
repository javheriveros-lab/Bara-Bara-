import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { DealsModule } from '../deals/deals.module';
import { ReportsModule } from '../reports/reports.module';
import { VerificationModule } from '../verification/verification.module';
import { AdminController } from './admin.controller';
import { AdminGuard } from './admin.guard';

@Module({
  imports: [VerificationModule, BillingModule, ReportsModule, DealsModule],
  controllers: [AdminController],
  providers: [AdminGuard],
})
export class AdminModule {}
