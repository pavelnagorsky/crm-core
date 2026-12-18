import { registerDecorator, ValidationArguments } from 'class-validator';

/** A conflict check takes one edit: `week`, `override` or `deleteOverrideId`. */
export function ExactlyOneHoursChange() {
  return function (target: Function) {
    registerDecorator({
      name: 'exactlyOneHoursChange',
      target,
      propertyName: 'week',
      options: { message: 'Pass exactly one of week, override, deleteOverrideId' },
      validator: {
        validate(_value: unknown, args: ValidationArguments) {
          const dto = args.object as Record<string, unknown>;
          return (
            ['week', 'override', 'deleteOverrideId'].filter(
              (key) => dto[key] !== undefined && dto[key] !== null,
            ).length === 1
          );
        },
      },
    });
  };
}
