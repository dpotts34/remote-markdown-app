import type { NoteFile } from '../files/file-list';
import { getAttachment } from '../github/api';

interface Options {
  owner: string;
  repo: string;
  token: string;
  files: NoteFile[];
  cache: Map<string, Promise<Blob>>;
}

export function observeAttachments(root: HTMLElement, options: Options): () => void {
  const urls = new Set<string>();
  let active = true;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const image = entry.target as HTMLImageElement;
      const path = image.dataset.attachmentPath;
      const file = options.files.find(item => item.type === 'blob' && item.path === path);
      observer.unobserve(image);
      if (!file) continue;
      const mediaType = imageType(file.path);
      let blob = options.cache.get(file.sha);
      if (!blob) {
        blob = getAttachment(options.owner, options.repo, file.sha, options.token, mediaType);
        options.cache.set(file.sha, blob);
      }
      void blob.then(content => {
        if (!active) return;
        const url = URL.createObjectURL(content);
        urls.add(url);
        image.src = url;
      }).catch(() => {
        if (active) image.replaceWith(document.createTextNode(`Could not load attachment: ${file.name}`));
      });
    }
  }, { rootMargin: '300px 0px' });
  root.querySelectorAll<HTMLImageElement>('img.private-attachment[data-attachment-path]').forEach(image => observer.observe(image));
  return () => {
    active = false;
    observer.disconnect();
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
  };
}

function imageType(path: string): string {
  const extension = path.split('.').pop()?.toLowerCase();
  if (extension === 'svg') return 'image/svg+xml';
  if (extension === 'jpg') return 'image/jpeg';
  return `image/${extension}`;
}
