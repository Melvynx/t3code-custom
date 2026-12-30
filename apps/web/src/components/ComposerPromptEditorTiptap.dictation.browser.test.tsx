import { createRef, useState } from "react";
import { describe, expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { LiveDictation } from "~/speech/liveDictation";
import { act, render } from "../../test/render";
import {
  ComposerPromptEditorTiptap as ComposerPromptEditor,
  type ComposerPromptEditorHandle,
} from "./ComposerPromptEditorTiptap";

async function dictateInto(value: string, richTextEnabled = true) {
  const editorRef = createRef<ComposerPromptEditorHandle>();
  let draft = value;
  function Composer() {
    const [prompt, setPrompt] = useState({ value, cursor: value.length });
    draft = prompt.value;
    return (
      <div style={{ width: 400 }}>
        <ComposerPromptEditor
          editorRef={editorRef}
          value={prompt.value}
          cursor={prompt.cursor}
          richTextEnabled={richTextEnabled}
          contextRecords={new Map()}
          skills={[]}
          disabled={false}
          placeholder="Ask anything"
          onChange={(value, cursor) => setPrompt({ value, cursor })}
          onPaste={() => {}}
        />
      </div>
    );
  }
  const screen = await render(<Composer />);
  const editor = screen.container.querySelector<HTMLElement>(".composer-tiptap")!;
  await act(async () => editorRef.current!.focusAt(value.length));
  const dictation = new LiveDictation({
    read: () => ({
      text: editorRef.current!.readSnapshot().value,
      selection: editorRef.current!.readSelectionRange(),
    }),
    edit: (edit) => editorRef.current!.dictation.edit(edit),
    show: (words) => editorRef.current!.dictation.show(words),
  });
  return {
    editor,
    editorRef,
    say: (committed: string, tentative = "") =>
      act(async () => dictation.update({ committed, tentative }, "en")),
    finish: (text: string) => act(async () => void dictation.finish(text, text)),
    get draft() {
      return draft;
    },
    get changing() {
      return editor.querySelector("[data-composer-dictated-words]");
    },
    get placeholder() {
      return screen.container.textContent!.includes("Ask anything");
    },
    [Symbol.asyncDispose]: () => screen[Symbol.asyncDispose](),
  };
}

describe("dictating into the message", () => {
  it("shows words that can still change in the text without adding them to the message", async () => {
    await using composer = await dictateInto("");
    expect(composer.placeholder).toBe(true);
    await composer.say("", "Hello");
    expect(composer.editor.textContent).toBe("Hello");
    expect(composer.placeholder).toBe(false);
    expect(composer.draft).toBe("");
    expect(getComputedStyle(composer.changing!).fontStyle).toBe("italic");

    await composer.say("Hello there", " my");
    expect(composer.draft).toBe("Hello there");
    expect(composer.editor.textContent).toBe("Hello there my");

    await composer.finish("Hello there my friend.");
    expect(composer.draft).toBe("Hello there my friend.");
    expect(composer.changing).toBeNull();
  });

  it("keeps writing after the dictated words while the person types elsewhere", async () => {
    await using composer = await dictateInto("");
    await composer.say("You can write", " in");
    await act(async () => composer.editorRef.current!.focusAt("You can".length));
    await userEvent.keyboard(" still");
    await composer.say("You can write in the", " middle");
    await userEvent.keyboard(" always");
    await composer.say("You can write in the middle", " of");
    await composer.finish("You can write in the middle of it.");
    expect(composer.draft).toBe("You can still always write in the middle of it.");
  });

  it("writes after what the person types at the end", async () => {
    await using composer = await dictateInto("");
    await composer.say("One", " two");
    await userEvent.keyboard(" (typed");
    await composer.say("One two", " three");
    await userEvent.keyboard(")");
    await composer.say("One two three");
    expect(composer.draft).toBe("One (typed) two three");
  });

  it("leaves a selection beside the dictated words as it is", async () => {
    await using composer = await dictateInto("");
    await composer.say("Replace this");
    await userEvent.keyboard(
      "{Shift>}{Control>}{Alt>}{/Alt}{/Control}{ArrowLeft}{ArrowLeft}{/Shift}",
    );
    await composer.say("Replace this now");
    await userEvent.keyboard("at");
    expect(composer.draft).toBe("Replace that now");
  });

  it.each([
    ["after bold text", "Some **bold** ", "Some **bold** words"],
    ["on the last line of a list", "- one\n- two", "- one\n- two words"],
    ["after an empty line", "First line\n\n", "First line\n\nwords"],
  ])("dictates %s", async (_, before, after) => {
    await using composer = await dictateInto(before);
    await composer.say("", "words");
    expect(composer.draft).toBe(before);
    await composer.say("words");
    expect(composer.draft).toBe(after);
    await composer.say("words and more");
    await composer.finish("words and more words");
    expect(composer.draft).toBe(`${after} and more words`);
  });

  it("dictates in the middle of several lines", async () => {
    await using composer = await dictateInto("First line\nLast line");
    await act(async () => composer.editorRef.current!.focusAt("First line".length));
    await composer.say("goes", " on");
    expect(composer.draft).toBe("First line goes\nLast line");
    expect(composer.changing!.parentElement!.textContent).toBe("First line goes on");
    await composer.finish("goes on here");
    expect(composer.draft).toBe("First line goes on here\nLast line");
  });

  it("keeps the newest words in sight", async () => {
    await using composer = await dictateInto("");
    const words = Array.from({ length: 200 }, (_, index) => `word${index}`);
    await composer.say(words.slice(0, 150).join(" "), ` ${words.slice(150, 153).join(" ")}`);
    await composer.say(words.slice(0, 190).join(" "), ` ${words.slice(190).join(" ")}`);
    const box = composer.editor.getBoundingClientRect();
    expect(composer.editor.scrollHeight).toBeGreaterThan(box.height + 100);
    expect(composer.changing!.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom);

    // Reading back up while speaking is not interrupted.
    composer.editor.scrollTop = 0;
    await composer.say(words.join(" "), " and more");
    expect(composer.editor.scrollTop).toBe(0);
  });
});
