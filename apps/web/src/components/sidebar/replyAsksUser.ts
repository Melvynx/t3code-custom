/** Only the end of a reply counts: a question asked and answered further up is not for the user. */
const TAIL_PARAGRAPHS = 3;

/** Agents append this reminder to unrelated chats, so it says nothing about the chat itself. */
const STANDING_REMINDER =
  /(?:brain|cerveau|origin\/main).*(?:sync|fusion|merge|github)|(?:sync|fusion|merge).*(?:brain|cerveau|origin\/main)/iu;

const any = (...patterns: RegExp[]) =>
  new RegExp(patterns.map((pattern) => pattern.source).join("|"), "iu");

/** "À faire de ton côté : rien", "Nothing needed from you". */
const NOTHING_TO_DO = any(
  /(?:côté|à toi|(?:dois|reste à) faire)[\s*_:]*(?:rien|aucune)/u,
  /rien à faire|rien de ton côté/u,
  /nothing (?:else )?(?:is )?(?:needed|required|left|to do|for you)|no action (?:is )?(?:needed|required)/u,
);

// JavaScript's \b ignores accented letters, so French endings use an explicit lookahead.
const REQUEST = any(
  // A question, unless it only quotes one: « On y va ? ».
  /\?[*_]*(?:\s*$|\s+(?![\s»"”]))/u,
  // French: a heading for the user, or a direct request for an answer.
  /(?:^|[\s*#])à (?:toi|faire de ton côté|toi de jouer)[\s*_]*(?::|de )/u,
  /ce (?:que tu dois|qu['’]il te (?:reste à|faut)) faire/u,
  /(?:^|[^\p{L}])(?:dis|donne|écris|envoie|confirme|réponds|montre|colle)-(?:le-)?moi(?!\p{L})/u,
  /(?:^|[^\p{L}])(?:dis|réponds|tape|écris) [*_]*[«"“]/u,
  /(?:j['’]attends|il me (?:manque|faut)|j['’]ai besoin de) (?:toujours |encore |juste )?(?:ton|ta|tes|que tu)(?!\p{L})/u,
  // English.
  /(?:let me know|tell me|waiting (?:for|on) you|up to you|i need your|needs? your|your (?:call|turn|go-ahead))(?!\p{L})/u,
  /(?:^|[^\p{L}])(?:reply|say|answer)(?: with)? [*_]*[«"“]/u,
);

/** Whether a finished reply ends by asking the user for an answer, a choice or an action. */
export function replyAsksUser(reply: string): boolean {
  const tail = reply
    .replace(/```[\s\S]*?```/gu, "")
    .split(/\n\s*\n/u)
    .map((paragraph) =>
      paragraph
        .split("\n")
        .filter((line) => !STANDING_REMINDER.test(line))
        .join(" ")
        .trim(),
    )
    .filter((paragraph) => paragraph !== "")
    .slice(-TAIL_PARAGRAPHS)
    .join("\n");
  return !NOTHING_TO_DO.test(tail) && tail.split("\n").some((line) => REQUEST.test(line));
}
