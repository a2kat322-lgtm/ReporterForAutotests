import { IsDateString, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator'

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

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
  @Matches(DATE_ONLY, { message: 'startedAt must be a YYYY-MM-DD date' })
  startedAt?: string

  @IsOptional()
  @IsDateString()
  @Matches(DATE_ONLY, { message: 'endedAt must be a YYYY-MM-DD date' })
  endedAt?: string
}
