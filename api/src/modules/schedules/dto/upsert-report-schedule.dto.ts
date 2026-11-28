import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator'

export const SCHEDULE_FREQUENCIES = ['daily', 'weekdays'] as const
export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number]

/** `HH:mm` wall clock of `APP_TIME_ZONE`; seconds are added by the database. */
const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/

/** Body of `PUT /periods/:periodId/schedule`: the whole schedule, not a patch. */
export class UpsertReportScheduleDto {
  /** Omitted means «enabled»; the UI always sends the switch state. */
  @IsOptional()
  @IsBoolean()
  enabled?: boolean

  /** `daily` runs every day, `weekdays` skips Saturday and Sunday. */
  @IsIn(SCHEDULE_FREQUENCIES)
  frequency: ScheduleFrequency

  @IsString()
  @Matches(TIME_OF_DAY, { message: 'timeOfDay must be a HH:mm time' })
  timeOfDay: string

  /** The report covers the previous N hours up to the run, clipped to the period. */
  @IsInt()
  @Min(1)
  @Max(720)
  windowHours: number

  /** `{date}`, `{time}` and `{period}` placeholders; the result must be non-empty. */
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  nameTemplate: string
}
