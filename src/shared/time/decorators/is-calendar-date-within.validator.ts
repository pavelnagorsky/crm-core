import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { TimeUtils } from '../time.utils.js';

@ValidatorConstraint({ name: 'isCalendarDateWithin', async: false })
export class IsCalendarDateWithinConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    const [property, maxDays] = args.constraints as [string, number];
    const other = (args.object as Record<string, unknown>)[property];
    // A missing or invalid side is reported by the validators of its own property.
    if (typeof value !== 'string' || typeof other !== 'string') return true;
    const days =
      (TimeUtils.dateOnly(value).getTime() -
        TimeUtils.dateOnly(other).getTime()) /
        86_400_000 +
      1;
    return Number.isNaN(days) || days <= maxDays;
  }

  defaultMessage(args: ValidationArguments): string {
    const [property, maxDays] = args.constraints as [string, number];
    return `$property must be at most ${maxDays} days from ${property}, both inclusive`;
  }
}

/** A calendar day ("YYYY-MM-DD") at most `maxDays` days from another property, both inclusive. */
export function IsCalendarDateWithin(
  property: string,
  maxDays: number,
  options?: ValidationOptions,
): PropertyDecorator {
  return (target, propertyKey) => {
    registerDecorator({
      target: target.constructor,
      propertyName: propertyKey as string,
      options,
      constraints: [property, maxDays],
      validator: IsCalendarDateWithinConstraint,
    });
  };
}
