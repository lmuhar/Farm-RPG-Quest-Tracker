import path from 'path';
import { fileURLToPath } from 'url';
import { createApp } from './app';

declare const __SUPABASE_URL__: string;
declare const __SUPABASE_ANON_KEY__: string;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.PORT ?? '8080', 10);

const app = createApp({
  supabaseUrl: __SUPABASE_URL__,
  supabaseAnonKey: __SUPABASE_ANON_KEY__,
  distDir: path.join(__dirname, '../dist'),
});

app.listen(PORT, () => {
  console.log(`Farm RPG Tracker running on port ${PORT}`);
});
