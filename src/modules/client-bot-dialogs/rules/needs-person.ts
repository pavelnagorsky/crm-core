/** Health: a service made for it («массаж для беременных») is booked as any other. */
const HEALTH =
  /(?<!\p{L})(?:аллерг|(?<!для\s)беремен|противопоказ|диабет|онколог|эпилепс|кормл[юя]\S*\s+грудью|ожог|обожг|обж[её]г|волдыр|кровоточ|кровотеч|нагно|инфекц|сыпь|от[её]кл|порезал|воспал|опухл|allerg|pregnan)/iu;
/** «Аллергии нет» is no question, whatever else is. */
const HEALTHY =
  /(?<!\p{L})(?:(?:нет|без)\s+(?:никакой\s+)?аллерги\p{L}*|аллерги\p{L}*\s+(?:у\s+(?:меня|не[её]|него)\s+)?нет(?!\p{L}))/giu;
const MONEY_BACK = [
  /(?<!\p{L})возврат(?!\p{L}*\s+к\s)/iu,
  /(?<!\p{L})(?:верн(?:ите|уть|[её]те|ут)|возвращ\p{L}+)\s+(?:\p{L}+\s+){0,2}(?:деньги|денег|предоплат|оплат|сумм)/iu,
  /(?<!\p{L})(?:деньги|предоплат\p{L}*|оплат\p{L}*)\s+(?:\p{L}+\s+)?(?:назад|обратно|верн)/iu,
  /(?<!\p{L})списал\p{L}*\s+(?:\p{L}+\s+){0,2}(?:дважды|(?:два|2)\s+раза|лишн)|refund/iu,
];
const COMPLAINT =
  /(?<!\p{L})(?:жалоб|(?:по)?жалов(?:а|у)|претензи|в\s+суд(?!\p{L})|потребнадзор|прокурат|испортил|сожг|сж[её]г|изуродова|травм|ужасн\p{L}*\s+(?:работ|обслуж|маст|стриж|сервис)|обманул|нахамил|хамят|хамств|нагрубил|отвратительн|мошенни|(?:плох|негативн)\p{L}*\s+отзыв|поставлю\s+[^.!?]{0,20}(?:единиц|одну\s+зв)|complain)/iu;
/** Whoever is late is waited for or not by people only. */
const LATE =
  /(?<!\p{L})(?:опаздыва|опозда|задерж(?:усь|иваюсь|имся|иваемся)|застрял|не\s+успева(?:ю|ем)|(?:буду|будем|приду|прид[её]м|подъеду)\s+(?:\p{L}+\s+)?позже\s+на|на\s+\d+\s*мин\p{L}*\s+позже|running\s+late)/iu;
/** Not «двух человек». */
const STAFF =
  '(?:админ|менедж|(?<!(?:\\d|одн|дв|тр|чет|пят|неск)\\p{L}*\\s+)человек|оператор|руковод|владел|директор|начальств)';
const HUMAN = [
  /(?<!\p{L})(?:перезвон\p{L}*\s+мне|(?:позвоните|наберите)\s+(?:мне|меня)|жив(?:ого|ым|ой)\s+(?:человек|оператор))/iu,
  new RegExp(
    `(?<!\\p{L})(?:позов|позвать|переда|соедини|пригласи|переключи|(?:по)?говорить\\s+с|свяжите|связаться|дайте|можно|нужен|нужно)\\p{L}*\\s+(?:\\p{L}+\\s+){0,3}${STAFF}`,
    'iu',
  ),
];

/**
 * Texts that go to a person of the salon at once, whatever the AI would make of them: a wrong word here costs health,
 * money or the client. Rough on purpose and short: everything finer is for the instructions and the check of the answer.
 */
export function needsPerson(fresh: readonly string[]): boolean {
  const text = fresh.join('\n');
  return (
    HEALTH.test(text.replace(HEALTHY, '')) ||
    [...MONEY_BACK, COMPLAINT, LATE, ...HUMAN].some((words) => words.test(text))
  );
}
