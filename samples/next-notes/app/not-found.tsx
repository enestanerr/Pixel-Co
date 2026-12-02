import Link from 'next/link';

export default function NotFound() {
  return (
    <section className="card">
      <h1>Not bulunamadı</h1>
      <p>Bu not silinmiş ya da sana ait değil.</p>
      <Link href="/">Notlara dön</Link>
    </section>
  );
}
