import type { APIContext } from "astro";
import { newsFeed } from "../../../lib/feeds.ts";
import { DEFAULT_LOCALE, locales } from "../../../lib/site.ts";

export const getStaticPaths = () =>
  locales.filter((l) => l !== DEFAULT_LOCALE).map((locale) => ({ params: { locale } }));

export const GET = ({ params }: APIContext) => newsFeed(params.locale!);
