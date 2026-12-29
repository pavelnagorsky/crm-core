const PRODUCTION_HOST = 'klendo.by';

/** Production is told by DOMAIN: `NODE_ENV` is `production` in every image, stage included. */
export function isProductionDomain(domain = process.env.DOMAIN): boolean {
  return (
    URL.canParse(domain ?? '') && new URL(domain!).hostname === PRODUCTION_HOST
  );
}
