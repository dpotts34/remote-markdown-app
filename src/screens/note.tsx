
interface Props {
  title: string;
  content: string;
  onBack(): void;
}

export function NoteScreen({ title, content, onBack }: Props) {
  return <main class="panel note-panel">
    <header class="screen-header note-header">
      <button class="back-button" onClick={onBack} aria-label="Back to folder">‹</button>
      <h1>{title}</h1>
    </header>
    <article class="markdown-body" dangerouslySetInnerHTML={{ __html: content }} />
  </main>;
}
