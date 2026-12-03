/* eslint-disable no-unused-expressions */
import { expect } from '@open-wc/testing';

import { prettifyXml } from '../src/functions/common-function.js';

describe('prettifyXml', () => {
  it('indents nested elements', () => {
    expect(prettifyXml('<a><b><c>1</c></b><d/></a>')).to.equal(
      '<a>\n  <b>\n    <c>1</c>\n  </b>\n  <d/>\n</a>',
    );
  });

  it('replaces existing whitespace between elements', () => {
    expect(prettifyXml('<a>\n\n        <b/>   </a>')).to.equal('<a>\n  <b/>\n</a>');
  });

  it('normalizes the whitespace of text-only elements', () => {
    expect(prettifyXml('<a><b>  two \n words </b></a>')).to.equal('<a>\n  <b>two words</b>\n</a>');
  });

  it('leaves mixed content alone', () => {
    expect(prettifyXml('<p>a <b>bold</b> word</p>')).to.equal('<p>a <b>bold</b> word</p>');
  });

  it('keeps attributes, namespaces, comments and CDATA', () => {
    expect(
      prettifyXml('<a xmlns:p="urn:p" p:x="1"><!--c--><p:b><![CDATA[ <x> ]]></p:b></a>'),
    ).to.equal('<a xmlns:p="urn:p" p:x="1">\n  <!--c-->\n  <p:b><![CDATA[ <x> ]]></p:b>\n</a>');
  });

  it('returns unparseable input unchanged', () => {
    expect(prettifyXml('<a>')).to.equal('<a>');
  });
});
