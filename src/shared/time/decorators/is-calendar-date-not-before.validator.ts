import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'isCalendarDateNotBefore', async: false })
export class IsCalendarDateNotBeforeConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    const [property] = args.constraints as [string];
    const other = (args.object as Record<string, unknown>)[property];
    // "YYYY-MM-DD" strings sort like the days they name. A missing or invalid side is
    // reported by the validators of its own property.
    if (typeof value !== 'string' || typeof other !== 'string') return true;
    return value >= other;
  }

  defaultMessage(args: ValidationArguments): string {
    return `$property must not be before ${args.constraints[0] as string}`;
  }
}

/** A calendar day ("YYYY-MM-DD") that is the same day as, or after, the day of another property. */
export function IsCalendarDateNotBefore(
  property: string,
  options?: ValidationOptions,
): PropertyDecorator {
  return (target, propertyKey) => {
    registerDecorator({
      target: target.constructor,
      propertyName: propertyKey as string,
      options,
      constraints: [property],
      validator: IsCalendarDateNotBeforeConstraint,
    });
  };
}
