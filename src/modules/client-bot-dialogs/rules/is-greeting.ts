const GREETING =
  /^(?:(?:здравствуйте|здраствуйте|привет(?:ик|ствую)?|добр(?:ый|ое|ого)\s+(?:день|дня|утро|утра|вечер|вечера)|доброго\s+времени\s+суток|хай|hi|hello|hey|вітаю|добры\s+дзень)[\s!.,)(]*)+$/iu;

/** Nothing but a hello: answered without the AI and not counted. */
export function isGreeting(texts: readonly string[]): boolean {
  return (
    texts.length > 0 &&
    texts.every((text) =>
      GREETING.test(
        text.replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').trim(),
      ),
    )
  );
}
