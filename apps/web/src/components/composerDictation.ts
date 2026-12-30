import {
  flatToPm,
  markdownToFlat,
  serializeEditorDoc,
} from "@t3tools/client-runtime/composer-editor/rich-text-doc";
import { Extension, type Editor } from "@tiptap/core";
import type { Mark } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

import type { LiveDraftEdit } from "../speech/liveDictation";

type DictatedWords = { readonly pos: number; readonly text: string };

const dictatedWordsKey = new PluginKey<DictatedWords | null>("composer-dictated-words");

/** The words a running dictation can still change, shown in the editor without joining its text. */
export const ComposerDictationExtension = Extension.create({
  name: "composer-dictation",
  addProseMirrorPlugins() {
    return [
      new Plugin<DictatedWords | null>({
        key: dictatedWordsKey,
        state: {
          init: () => null,
          apply(tr, words) {
            const shown = tr.getMeta(dictatedWordsKey) as DictatedWords | null | undefined;
            if (shown !== undefined) return shown;
            return words && tr.docChanged ? { ...words, pos: tr.mapping.map(words.pos) } : words;
          },
        },
        props: {
          decorations(state) {
            const words = dictatedWordsKey.getState(state);
            if (!words) return null;
            const element = (view: { dom: HTMLElement }) => {
              const span = view.dom.ownerDocument.createElement("span");
              span.dataset.composerDictatedWords = "";
              span.contentEditable = "false";
              span.className = "italic text-muted-foreground";
              span.textContent = words.text;
              return span;
            };
            return DecorationSet.create(state.doc, [
              Decoration.widget(words.pos, element, { side: 1, key: words.text }),
            ]);
          },
        },
      }),
    ];
  },
});

function documentPosition(state: EditorState, offset: number): number {
  const map = serializeEditorDoc(state.doc);
  return flatToPm(map, markdownToFlat(map, offset));
}

/** Whether the caret is at `position` and in sight, so the box scrolls along with new words. */
function caretStaysAt(editor: Editor, position: number): boolean {
  const { selection } = editor.state;
  if (!selection.empty || selection.head !== position) return false;
  const caret = editor.view.coordsAtPos(position);
  const box = editor.view.dom.getBoundingClientRect();
  return caret.bottom > box.top && caret.top < box.bottom;
}

/** Scrolls only the editor's own box, down to `bottom`. */
function revealBottom(editor: Editor, bottom: number): void {
  const scroller = editor.view.dom;
  const limit =
    scroller.getBoundingClientRect().bottom - parseFloat(getComputedStyle(scroller).paddingBottom);
  if (bottom > limit) scroller.scrollTop += bottom - limit;
}

/** Writes dictated text while the person keeps their caret and selection. False during composition. */
export function editDictation(editor: Editor, edit: LiveDraftEdit): boolean {
  const { view, state } = editor;
  if (view.composing) return false;
  const from = documentPosition(state, edit.start);
  const to = edit.end === edit.start ? from : documentPosition(state, edit.end);
  const follows = caretStaysAt(editor, to) && !(edit.keepCaret && from === to);
  const source = serializeEditorDoc(state.doc).value;
  const expected = source.slice(0, edit.start) + edit.text + source.slice(edit.end);
  const write = (marks: readonly Mark[]) =>
    edit.text
      ? state.tr.replaceWith(from, to, state.schema.text(edit.text, marks))
      : state.tr.delete(from, to);
  // At a style's edge the offset says which side it is on; plain text there leaves the style.
  let tr = write(state.doc.resolve(from).marks());
  if (serializeEditorDoc(tr.doc).value !== expected) {
    const plain = write([]);
    if (serializeEditorDoc(plain.doc).value === expected) tr = plain;
  }
  const { selection } = state;
  // A caret goes along with the words written at it, but a selection never grows over them.
  if (from === to && selection instanceof TextSelection && (edit.keepCaret || !selection.empty)) {
    const end = Math.max(selection.anchor, selection.head);
    const place = (position: number) => tr.mapping.map(position, position === end ? -1 : 1);
    tr.setSelection(TextSelection.create(tr.doc, place(selection.anchor), place(selection.head)));
  }
  view.dispatch(tr);
  if (follows) revealBottom(editor, view.coordsAtPos(editor.state.selection.head).bottom);
  return true;
}

/** Shows `words` in the text at their offset, or nothing. */
export function showDictation(
  editor: Editor,
  words: { readonly offset: number; readonly text: string } | null,
): void {
  const { view, state } = editor;
  const shown = dictatedWordsKey.getState(state) ?? null;
  // Changing the page under an input method's composition would end it.
  if (words ? view.composing : !shown) return;
  if (!words) return view.dispatch(state.tr.setMeta(dictatedWordsKey, null));
  const pos = documentPosition(state, words.offset);
  if (shown?.pos === pos && shown.text === words.text) return;
  const follows = caretStaysAt(editor, pos);
  view.dispatch(state.tr.setMeta(dictatedWordsKey, { pos, text: words.text }));
  if (!follows) return;
  const element = view.dom.querySelector("[data-composer-dictated-words]");
  if (element) revealBottom(editor, element.getBoundingClientRect().bottom);
}
