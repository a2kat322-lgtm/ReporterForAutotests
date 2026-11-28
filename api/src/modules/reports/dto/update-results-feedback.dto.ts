import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator'

/**
 * Feedback for a whole error group: the report UI sends the ids of every
 * failed/broken run with the same normalized message, so one request covers
 * all of them instead of N single-result calls.
 */
export class UpdateResultsFeedbackDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(2000)
  @IsInt({ each: true })
  @Min(1, { each: true })
  resultIds: number[]

  @IsOptional()
  @IsString()
  @MaxLength(120)
  failureReason?: string | null

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  failureComment?: string | null
}
