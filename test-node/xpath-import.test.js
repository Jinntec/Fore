it('the XPath layer can be imported without a DOM', async () => {
  await expect(import('../src/xpath-path.js')).resolves.toHaveProperty('getPath');
});
