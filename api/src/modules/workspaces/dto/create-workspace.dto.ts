import { Transform } from 'class-transformer'
import { IsString, Matches, MaxLength, MinLength } from 'class-validator'

// Letters of any script, so both `MyProject` and `МойПроект` are accepted; the
// first character cannot be a separator.
const NAME = /^[\p{L}\p{Nd}][\p{L}\p{Nd} ._\-]*$/u

export class CreateWorkspaceDto {
  // Surrounding whitespace is not part of the name; validate the trimmed value.
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Matches(NAME, { message: 'name must contain only letters, digits, spaces and . _ -' })
  name: string
}
