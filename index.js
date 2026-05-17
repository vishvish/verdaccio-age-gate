'use strict';

const DEFAULT_MIN_AGE_DAYS = 14;

/**
 * Verdaccio middleware plugin: verdaccio-age-gate
 *
 * Intercepts package metadata responses and strips any version whose
 * publish date is less than `min_age_days` old. If all versions of a
 * package are too new, the request returns 404.
 *
 * Configuration (config.yaml):
 *
 *   middlewares:
 *     age-gate:
 *       enabled: true
 *       min_age_days: 14   # default: 14
 */
module.exports = function (config, options) {
  const minAgeDays = options?.config?.min_age_days ?? DEFAULT_MIN_AGE_DAYS;
  const minAgeMs = minAgeDays * 24 * 60 * 60 * 1000;
  const logger = options?.logger ?? console;

  return {
    register_middlewares(app, _auth, _storage) {
      app.use('/:package', (req, res, next) => {
        if (!req.accepts('application/json')) return next();

        const origJson = res.json.bind(res);
        res.json = function (body) {
          if (body && typeof body === 'object' && body.versions && body.time) {
            const now = Date.now();
            const cutoff = now - minAgeMs;
            const tooNew = [];

            for (const [version, publishedStr] of Object.entries(body.time)) {
              if (version === 'created' || version === 'modified') continue;
              if (new Date(publishedStr).getTime() > cutoff) {
                tooNew.push(version);
              }
            }

            for (const version of tooNew) {
              delete body.versions[version];
              delete body.time[version];
              if (body['dist-tags']) {
                for (const [tag, v] of Object.entries(body['dist-tags'])) {
                  if (v === version) delete body['dist-tags'][tag];
                }
              }
            }

            if (Object.keys(body.versions).length === 0) {
              return res.status(404).json({
                error: `All versions of ${body.name} are newer than ${minAgeDays} days and blocked by age-gate policy.`,
              });
            }

            if (tooNew.length > 0) {
              logger.warn(
                { pkg: body.name, blocked: tooNew },
                `age-gate: blocked ${tooNew.length} version(s) of @{pkg} newer than ${minAgeDays} days`
              );
            }
          }
          return origJson(body);
        };

        next();
      });
    },
  };
};
