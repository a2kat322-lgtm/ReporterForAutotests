import { IsDateString, IsOptional, IsString, Matches, MinLength } from 'class-validator'

const DATE_OR_DATE_TIME = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2})?$/

export class UpdateReportDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string

  @IsOptional()
  @IsDateString()
  @Matches(DATE_OR_DATE_TIME, { message: 'startDate must be a YYYY-MM-DD or YYYY-MM-DDTHH:mm date' })
  startDate?: string

  @IsOptional()
  @IsDateString()
  @Matches(DATE_OR_DATE_TIME, { message: 'endDate must be a YYYY-MM-DD or YYYY-MM-DDTHH:mm date' })
  endDate?: string
}
