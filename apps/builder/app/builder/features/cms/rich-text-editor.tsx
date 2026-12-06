import { useEffect, useRef } from "react";
import {
  $getRoot,
  $createParagraphNode,
  $getSelection,
  $isDecoratorNode,
  $isElementNode,
  $isRangeSelection,
  FORMAT_TEXT_COMMAND,
  type EditorState,
  type LexicalNode,
  type LexicalEditor,
} from "lexical";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { LinkPlugin } from "@lexical/react/LexicalLinkPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createHeadingNode, HeadingNode, QuoteNode } from "@lexical/rich-text";
import {
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  ListItemNode,
  ListNode,
} from "@lexical/list";
import { LinkNode, TOGGLE_LINK_COMMAND } from "@lexical/link";
import { $generateHtmlFromNodes, $generateNodesFromDOM } from "@lexical/html";
import { $setBlocksType } from "@lexical/selection";
import { Button, cssVar, Flex, theme } from "@webstudio-is/design-system";
import { isSafeLinkUrl } from "./model";

const nodes = [HeadingNode, QuoteNode, ListNode, ListItemNode, LinkNode];

const Toolbar = ({ disabled }: { disabled?: boolean }) => {
  const [editor] = useLexicalComposerContext();
  const heading = (tag: "h2" | "h3") =>
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        $setBlocksType(selection, () => $createHeadingNode(tag));
      }
    });
  const paragraph = () =>
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        $setBlocksType(selection, () => $createParagraphNode());
      }
    });
  const link = () => {
    const url = window.prompt("Link URL (https://, mailto:, tel: or /path)");
    if (url === null) {
      return;
    }
    if (url.trim() === "") {
      editor.dispatchCommand(TOGGLE_LINK_COMMAND, null);
    } else if (isSafeLinkUrl(url)) {
      editor.dispatchCommand(TOGGLE_LINK_COMMAND, url.trim());
    } else {
      window.alert("Only https://, http://, mailto:, tel: or /relative links.");
    }
  };
  const buttons: [string, () => void][] = [
    ["B", () => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "bold")],
    ["I", () => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "italic")],
    ["Link", link],
    ["P", paragraph],
    ["H2", () => heading("h2")],
    ["H3", () => heading("h3")],
    [
      "List",
      () => editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined),
    ],
    [
      "1. List",
      () => editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined),
    ],
  ];
  return (
    <Flex gap="1" wrap="wrap" css={{ padding: theme.spacing[3] }}>
      {buttons.map(([label, run]) => (
        <Button
          key={label}
          type="button"
          color="ghost"
          disabled={disabled}
          // keep the editor selection when clicking a toolbar button
          onMouseDown={(event) => event.preventDefault()}
          onClick={run}
        >
          {label}
        </Button>
      ))}
    </Flex>
  );
};

const EditableSync = ({ disabled }: { disabled?: boolean }) => {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    editor.setEditable(disabled !== true);
  }, [editor, disabled]);
  return null;
};

// Loads the initial HTML once; later edits come from the user, not from props.
const InitialHtml = ({ html }: { html: string }) => {
  const [editor] = useLexicalComposerContext();
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) {
      return;
    }
    loaded.current = true;
    editor.update(
      () => {
        const root = $getRoot();
        root.clear();
        const dom = new DOMParser().parseFromString(html, "text/html");
        // the root only holds blocks: wrap runs of inline nodes in paragraphs
        let run: LexicalNode[] = [];
        const flush = () => {
          if (run.length > 0) {
            root.append($createParagraphNode().append(...run));
            run = [];
          }
        };
        for (const node of $generateNodesFromDOM(editor, dom)) {
          if (
            $isDecoratorNode(node) ||
            ($isElementNode(node) && node.isInline() === false)
          ) {
            flush();
            root.append(node);
          } else {
            run.push(node);
          }
        }
        flush();
        if (root.getChildrenSize() === 0) {
          root.append($createParagraphNode());
        }
      },
      // history-merge: not an undo step and not reported to OnChangePlugin, so
      // opening an item neither marks the form dirty nor lets undo empty it
      { tag: "history-merge" }
    );
  }, [editor, html]);
  return null;
};

export const RichTextEditor = ({
  initialHtml,
  onChange,
  disabled,
}: {
  initialHtml: string;
  onChange: (html: string) => void;
  disabled?: boolean;
}) => {
  const handleChange = (_state: EditorState, editor: LexicalEditor) => {
    editor.read(() => {
      const empty = $getRoot().getTextContent().trim() === "";
      onChange(empty ? "" : $generateHtmlFromNodes(editor));
    });
  };
  return (
    <LexicalComposer
      initialConfig={{
        namespace: "cms-rich-text",
        nodes,
        editable: disabled !== true,
        onError: (error) => {
          console.error(error);
        },
      }}
    >
      <div
        style={{
          border: `1px solid ${cssVar("--border-default")}`,
          borderRadius: theme.borderRadius[4],
          opacity: disabled ? 0.6 : 1,
        }}
      >
        <Toolbar disabled={disabled} />
        <div style={{ padding: theme.spacing[5], minHeight: 120 }}>
          <RichTextPlugin
            contentEditable={
              <ContentEditable
                aria-label="Rich text"
                style={{ outline: "none", minHeight: 100 }}
              />
            }
            ErrorBoundary={LexicalErrorBoundary}
          />
        </div>
      </div>
      <HistoryPlugin />
      <ListPlugin />
      <LinkPlugin validateUrl={isSafeLinkUrl} />
      <EditableSync disabled={disabled} />
      <InitialHtml html={initialHtml} />
      <OnChangePlugin ignoreSelectionChange onChange={handleChange} />
    </LexicalComposer>
  );
};
