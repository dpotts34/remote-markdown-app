import { folderOf } from '../files/paths';
import { hrefForFolder, routeTo } from '../routes/router';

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

/** Shows where an open file is. Each part opens that folder. */
export function FileLocation({ path }: { path: string }) {
  return <FolderPath path={folderOf(path)} label="Location" onOpen={target => routeTo('folder', target)} />;
}
