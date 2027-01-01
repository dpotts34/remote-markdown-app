export function isNote(path: string): boolean {
  return /\.(?:md|markdown)$/i.test(path);
}

export function isPdf(path: string): boolean {
  return /\.pdf$/i.test(path);
}

export function isImage(path: string): boolean {
  return /\.(?:png|jpe?g|gif|webp|bmp|ico|svg|avif|heic)$/i.test(path);
}

export function imageMediaType(path: string): string {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  return `image/${extension === 'jpg' ? 'jpeg' : extension === 'svg' ? 'svg+xml' : extension}`;
}
