import { IsDateString, IsOptional, IsString, Matches, MinLength } from 'class-validator'

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

export class UpdateReportDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string

  @IsOptional()
  @IsDateString()
  @Matches(DATE_ONLY, { message: 'startDate must be a YYYY-MM-DD date' })
  startDate?: string

  @IsOptional()
  @IsDateString()
  @Matches(DATE_ONLY, { message: 'endDate must be a YYYY-MM-DD date' })
  endDate?: string
}
