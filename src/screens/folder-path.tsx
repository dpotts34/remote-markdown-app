import { hrefForFolder } from '../routes/router';

export function FolderPath({ path, label, onOpen }: { path: string; label: string; onOpen(path: string): void }) {
  const crumbs = path ? path.split('/') : [];
  return <nav class="breadcrumbs" aria-label={label}>
    <a href={hrefForFolder('')} onClick={event => { event.preventDefault(); onOpen(''); }}>Notes repo</a>
    {crumbs.map((crumb, index) => {
      const target = crumbs.slice(0, index + 1).join('/');
      return <span key={target}><span aria-hidden="true"> / </span><a href={hrefForFolder(target)} onClick={event => { event.preventDefault(); onOpen(target); }}>{crumb}</a></span>;
    })}
  </nav>;
}
