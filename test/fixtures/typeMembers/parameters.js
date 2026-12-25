/**
 * @typedef {object} Options
 * @property {string} label the label
 */

/**
 * @param {Options} options the options
 * @param {number} count the count
 */
export function repeat(options, /** @deprecated legacy */ count) {
  return options.label.repeat(count)
}

/**
 * @param {object} opts the opts
 * @param {string} opts.a the a
 */
export function nested(opts) {
  return opts.a
}

/**
 * @param config {object} the config
 * @param config.inner {object} the inner object
 * @param config.inner.b {string} the b
 */
export function nameFirst(/** @deprecated legacy */ config) {
  return config.inner.b
}
