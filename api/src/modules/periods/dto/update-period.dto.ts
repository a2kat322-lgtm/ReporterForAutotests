import { IsDateString, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator'

const DATE_OR_DATE_TIME = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2})?$/

export class UpdatePeriodDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  environment?: string

  @IsOptional()
  @IsDateString()
  @Matches(DATE_OR_DATE_TIME, { message: 'startedAt must be a YYYY-MM-DD or YYYY-MM-DDTHH:mm date' })
  startedAt?: string

  @IsOptional()
  @IsDateString()
  @Matches(DATE_OR_DATE_TIME, { message: 'endedAt must be a YYYY-MM-DD or YYYY-MM-DDTHH:mm date' })
  endedAt?: string
}
