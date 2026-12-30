import { describe, expect, it } from "vite-plus/test";

import { LiveDictation, type LiveDraftEdit } from "./liveDictation";

/** An editor whose caret follows words written at it, as the message composer's does. */
function fakeDraft(text = "", start = text.length, end = start) {
  let now = 0;
  const editor = {
    text,
    selection: { start, end },
    shown: null as { offset: number; text: string } | null,
    blocked: false,
    type(at: number, typed: string, removed = 0) {
      editor.text = text_(at, at + removed, typed);
      editor.selection = { start: at + typed.length, end: at + typed.length };
    },
    wait: (milliseconds: number) => (now += milliseconds),
    /** The draft as it looks, with the words that can still change in brackets. */
    get view() {
      const { shown } = editor;
      return shown
        ? `${editor.text.slice(0, shown.offset)}[${shown.text}]${editor.text.slice(shown.offset)}`
        : editor.text;
    },
  };
  const text_ = (from: number, to: number, inserted: string) =>
    editor.text.slice(0, from) + inserted + editor.text.slice(to);
  const edit = ({ start, end, text, keepCaret }: LiveDraftEdit) => {
    if (editor.blocked) return false;
    editor.text = text_(start, end, text);
    const caret = editor.selection.end;
    const moved =
      caret < start || (caret === start && start === end && keepCaret)
        ? caret
        : caret <= end
          ? start + text.length
          : caret + text.length - (end - start);
    editor.selection = { start: moved, end: moved };
    return true;
  };
  const dictation = new LiveDictation(
    {
      read: () => ({ text: editor.text, selection: editor.selection }),
      edit,
      show: (words) => {
        editor.shown = words && { ...words };
      },
    },
    () => now,
  );
  const say = (committed: string, tentative = "") =>
    dictation.update({ committed, tentative }, "fr");
  return { editor, dictation, say };
}

describe("dictating into a draft", () => {
  it("writes settled words and shows the ones that can still change after them", () => {
    const { editor, dictation, say } = fakeDraft();
    say("", "Bonjour");
    expect(editor.view).toBe("[Bonjour]");
    say("Bonjour", " je voudrais");
    expect(editor.view).toBe("Bonjour[ je voudrais]");
    say("Bonjour je", " voulais dire");
    expect(editor.view).toBe("Bonjour je[ voulais dire]");
    expect(dictation.finish("Bonjour je voulais dire.", "Bonjour je voulais dire.")).toBe(
      "Bonjour je voulais dire.",
    );
    expect(editor.view).toBe("Bonjour je voulais dire.");
    expect(editor.selection.end).toBe(editor.text.length);
  });

  it("goes on after the dictated words while the person edits the middle", () => {
    const { editor, dictation, say } = fakeDraft();
    say("Quand on écrit", " ça");
    editor.type(9, "vraiment ");
    expect(editor.text).toBe("Quand on vraiment écrit");
    say("Quand on écrit ça vient", " donner");
    expect(editor.view).toBe("Quand on vraiment écrit ça vient[ donner]");
    // The caret stayed where the person was typing.
    expect(editor.selection.end).toBe(18);
    editor.type(18, "bien ");
    say("Quand on écrit ça vient donner", "");
    expect(editor.text).toBe("Quand on vraiment bien écrit ça vient donner");
    expect(dictation.finish("Quand on écrit ça vient donner deux lignes.", "")).toBe(
      "Quand on vraiment bien écrit ça vient donner deux lignes.",
    );
  });

  it("writes after what the person types at the end, without moving their caret", () => {
    const { editor, say } = fakeDraft();
    say("On a le texte");
    editor.type(13, " (ici)");
    say("On a le texte et les boutons");
    expect(editor.text).toBe("On a le texte (ici) et les boutons");
    expect(editor.selection.end).toBe(19);
    editor.type(19, " !");
    say("On a le texte et les boutons en dessous");
    expect(editor.text).toBe("On a le texte (ici) ! et les boutons en dessous");
    expect(editor.selection.end).toBe(21);
  });

  it("takes the caret along again once the person stops typing", () => {
    const { editor, say } = fakeDraft();
    say("un");
    editor.type(2, ",");
    say("un");
    editor.wait(1_500);
    say("un deux");
    expect(editor.text).toBe("un, deux");
    expect(editor.selection.end).toBe(8);
  });

  it("never brings back dictated words the person deleted", () => {
    const { editor, dictation, say } = fakeDraft();
    say("Alors euh on y va");
    editor.type(6, "", 4);
    expect(editor.text).toBe("Alors on y va");
    say("Alors euh on y va maintenant");
    expect(editor.text).toBe("Alors on y va maintenant");
    expect(dictation.finish("Alors euh on y va maintenant.", "")).toBe("Alors on y va maintenant.");
  });

  it("rewrites its own words when the recognizer changes its mind", () => {
    const { editor, say } = fakeDraft("Note: ");
    say("the motion");
    say("Le motion design");
    expect(editor.text).toBe("Note: Le motion design");
  });

  it("dictates into the middle of a text, and keeps the space after it", () => {
    const { editor, dictation, say } = fakeDraft("Un début et une fin", 9);
    say("", "très long");
    expect(editor.view).toBe("Un début [très long ]et une fin");
    say("très", " long");
    expect(editor.view).toBe("Un début très[ long] et une fin");
    expect(dictation.finish("très long", "très long")).toBe("Un début très long et une fin");
  });

  it("replaces a selection, and Esc brings it back", () => {
    const { editor, dictation, say } = fakeDraft("Garde ce mot ici", 9, 12);
    say("truc", " là");
    expect(editor.view).toBe("Garde ce truc[ là] ici");
    dictation.discard();
    expect(editor.view).toBe("Garde ce mot ici");
  });

  it("adds to a draft that is selected whole", () => {
    const { editor, say } = fakeDraft("Déjà écrit", 0, 10);
    say("la suite");
    expect(editor.text).toBe("Déjà écrit la suite");
  });

  it("discards only the words the person did not touch", () => {
    const { editor, dictation, say } = fakeDraft("Avant.");
    say("Un deux");
    editor.type(9, "s");
    say("Un deux trois");
    expect(editor.text).toBe("Avant. Uns deux trois");
    dictation.discard();
    expect(editor.text).toBe("Avant. Uns deux");
  });

  it("keeps every word heard when the recording breaks off", () => {
    const { editor, dictation, say } = fakeDraft();
    say("Presque", " fini");
    dictation.keep();
    expect(editor.view).toBe("Presque fini");
  });

  it("catches up after an edit it could not make", () => {
    const { editor, say } = fakeDraft();
    say("un");
    editor.blocked = true;
    say("un deux", " trois");
    expect(editor.text).toBe("un");
    editor.blocked = false;
    say("un deux trois", " quatre");
    expect(editor.view).toBe("un deux trois[ quatre]");
  });

  it("applies the cleaned up transcript only to words nobody edited", () => {
    const untouched = fakeDraft();
    untouched.say("euh bonjour");
    expect(untouched.dictation.finish("Bonjour.", "euh bonjour")).toBe("Bonjour.");

    const edited = fakeDraft();
    edited.say("euh bonjour");
    edited.editor.type(11, " Paul");
    expect(edited.dictation.finish("Bonjour, ça va ?", "euh bonjour ça va")).toBe(
      "euh bonjour Paul ça va",
    );
  });

  it("leaves a recording without words to the usual insertion", () => {
    const { editor, dictation, say } = fakeDraft("Texte");
    say("", "");
    expect(dictation.finish("Bonjour", "Bonjour")).toBeNull();
    expect(editor.text).toBe("Texte");
  });
});
