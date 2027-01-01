export function headingId(value: string): string {
  const heading = value.split('#').at(-1)?.trim() ?? '';
  return heading.toLocaleLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-');
}
