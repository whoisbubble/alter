import Link from "next/link";
export function Brand() {
  return (
    <Link
      href="/"
      translate="no"
      className="brand"
      aria-label="ALTER by bostoncrew"
    >
      <span />
      by bostoncrew
    </Link>
  );
}
