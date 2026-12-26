import { describe, expect, it } from "vite-plus/test";

import { replyAsksUser } from "./replyAsksUser";

describe("replyAsksUser", () => {
  it.each([
    "All tests pass.\n\nShould I push it?",
    "**Do I apply the same colors to the long video?** They were shot in the same room.",
    "The build is ready. Let me know which version you prefer.",
    'It is ready locally. Reply "Go" and I publish it.',
    "C'est prêt.\n\n**À toi :** compare les deux, puis dis-moi laquelle on garde.",
    "**À faire de ton côté :** clique sur la prochaine notification.",
    "**Ce que tu dois faire**\n1. Regarde la page.\n2. Réponds « Go ».",
    "Écris-moi « fait » et je vérifierai qu'il ne reste rien.",
    "Pour lancer, il me manque toujours ton OK sur le budget.",
  ])("sees a request in %j", (reply) => {
    expect(replyAsksUser(reply)).toBe(true);
  });

  it.each([
    "Pushed to main. All 12 tests pass.",
    "Everything is live. Nothing needed from you.",
    "C'est en ligne.\n\n**À faire de ton côté :** rien.",
    "Installé et vérifié. Tu n’as rien à faire.",
    "I renamed the section « Ready to start? » to « Pricing ».",
    "See https://example.com/a?b=c for the log.",
    "Done.\n\n```ts\nconst ok = ready ? 1 : 2;\n```",
    "Should I use Redis?\n\nI checked: no.\n\nThe cache stays in memory.\n\nTests pass.\n\nDone.",
    "C'est en ligne.\n\nTon brain n'est plus synchronisé avec GitHub : dis-moi si je fusionne.",
  ])("sees no request in %j", (reply) => {
    expect(replyAsksUser(reply)).toBe(false);
  });
});
