/** System fonts use explicit weights; do not accidentally lose headings or italics. */
import ts from 'typescript';
import { fontFamily, typography } from '@/design-system/tokens/typography';
const fs = jest.requireActual<typeof import('fs')>('fs');
function files(dir: string): string[] { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? entry.name === '__tests__' ? [] : files(dir + '/' + entry.name) : /\.tsx?$/.test(entry.name) ? [dir + '/' + entry.name] : []); }
it('uses one system family with explicit heading/body weights', () => {
  expect(new Set(Object.values(fontFamily)).size).toBe(1);
  expect(fontFamily.regular).not.toContain('BeVietnamPro');
  expect(typography.h1.fontWeight).toBe('700'); expect(typography.label.fontWeight).toBe('600'); expect(typography.body.fontWeight).toBe('400');
});
it('every direct family caller keeps an explicit weight, and italic callers keep italic', () => {
  const errors: string[] = []; let checked = 0;
  for (const file of files(__dirname + '/..')) {
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (ts.isObjectLiteralExpression(node)) for (const property of node.properties) {
        if (!ts.isPropertyAssignment(property) || property.name.getText(source) !== 'fontFamily' || !ts.isPropertyAccessExpression(property.initializer) || property.initializer.expression.getText(source) !== 'fontFamily') continue;
        checked++; const token = property.initializer.name.text;
        const names = node.properties.map(p => p.name?.getText(source));
        if (!(token in fontFamily) || !names.includes('fontWeight') || token.endsWith('Italic') && !names.includes('fontStyle')) errors.push(file + ':' + token);
      }
      ts.forEachChild(node, visit);
    }; visit(source);
  }
  expect(checked).toBeGreaterThan(100); expect(errors).toEqual([]);
});
