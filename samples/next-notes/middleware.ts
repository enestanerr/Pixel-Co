// /notes sayfaları ve not uçları yalnızca oturum açmış kullanıcıya açıktır;
// oturumu olmayan istek giriş sayfasına yönlendirilir.
export { default } from 'next-auth/middleware';

export const config = {
  matcher: ['/notes/:path*', '/api/notes/:path*'],
};
