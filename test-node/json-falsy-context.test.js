// `0`, `''` and `false` are values of JSON instances, expressions have to be able to read them.
import { createModel } from '../src/model/create-model.js';

describe('JSON values that are falsy in JavaScript', () => {
  it('are the context item of expressions', () => {
    const model = createModel({
      instances: { default: { json: { count: 0, name: '', done: false } } },
      binds: [
        { ref: '?count', constraint: '. >= 0', relevant: '. = 0' },
        { ref: '?name', constraint: 'string-length(.) < 3' },
        { ref: '?done', constraint: '. = false()', readonly: 'not(.)' },
      ],
    });
    expect(model.validate().valid).toBe(true);
    expect(model.item('?count').relevant).toBe(true);
    expect(model.item('?done').readonly).toBe(true);
    expect(model.initialChanges.errors).toEqual([]);
  });
});
