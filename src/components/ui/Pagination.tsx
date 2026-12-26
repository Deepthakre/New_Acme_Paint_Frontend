import Button from './Button';

interface PaginationProps {
  page: number;
  hasNext: boolean;
  onPage: (page: number) => void;
}

export default function Pagination({ page, hasNext, onPage }: PaginationProps) {
  return (
    <div className="flex gap-3 items-center mt-3 text-sm">
      <Button variant="violet" disabled={page <= 1} onClick={() => onPage(page - 1)}>← Prev</Button>
      <span className="text-ink-soft">Page {page}</span>
      <Button variant="violet" disabled={!hasNext} onClick={() => onPage(page + 1)}>Next →</Button>
    </div>
  );
}
