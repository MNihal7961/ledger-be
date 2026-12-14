import { env } from './config/env.ts';
import app from './app.ts';

app.listen(env.port, () => {
  console.log(`Server running on http://localhost:${env.port}`);
});
