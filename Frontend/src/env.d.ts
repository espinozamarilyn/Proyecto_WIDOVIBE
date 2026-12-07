/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly PUBLIC_API_URL: string;
  readonly PUBLIC_STUN_URL?: string;
  readonly PUBLIC_TURN_URL?: string;
  readonly PUBLIC_TURN_USERNAME?: string;
  readonly PUBLIC_TURN_CREDENTIAL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
