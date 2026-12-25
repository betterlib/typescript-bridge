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
