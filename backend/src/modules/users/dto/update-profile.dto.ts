import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, ValidateIf, registerDecorator } from 'class-validator';
import { NoProhibitedContent } from '../../../common/moderation/no-prohibited-content.decorator';
import { isValidClabe, normalizeClabe } from '../../../common/validation/clabe';
import { trim } from '../../../common/validation/transforms';

function IsClabe() {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'isClabe',
      target: object.constructor,
      propertyName,
      options: { message: 'La CLABE debe tener 18 dígitos y ser válida (revísala en la app de tu banco)' },
      validator: { validate: (value: unknown) => typeof value === 'string' && isValidClabe(value) },
    });
}

export class UpdateProfileDto {
  @IsOptional()
  @NoProhibitedContent()
  @Transform(trim)
  @IsString()
  @Length(2, 40)
  displayName?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 80)
  /** null o vacío borra la colonia. */
  neighborhood?: string | null;

  /** CLABE para recibir pagos. null la borra. */
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? normalizeClabe(value) : value))
  @IsClabe()
  payoutClabe?: string | null;

  /** Titular de la cuenta, tal como aparece en el banco. null lo borra. */
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @Transform(trim)
  @IsString()
  @Length(3, 80)
  payoutBeneficiary?: string | null;
}
