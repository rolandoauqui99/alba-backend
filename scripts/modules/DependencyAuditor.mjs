import fs from 'node:fs';
import path from 'node:path';
import {isBuiltin} from 'node:module';
import ts from 'typescript';

const dependencyName=specifier=>specifier.startsWith('@')?specifier.split('/').slice(0,2).join('/'):specifier.split('/')[0];
export class DependencyAuditor {
  constructor(graph){this.graph=graph;}
  scan(item){
    const references=new Set();
    const roots=['src','config-ui','examples','bin'].map(folder=>path.join(item.folder,folder)).filter(folder=>fs.existsSync(folder));
    if(!roots.length)roots.push(item.folder);
    const walk=folder=>{
      for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
        if(['node_modules','dist','out','tests','native','host','generated'].includes(entry.name))continue;
        const file=path.join(folder,entry.name);
        if(entry.isDirectory()){walk(file);continue;}
        if(!/\.(?:ts|tsx|js|mjs)$/.test(file)||file.endsWith('.d.ts'))continue;
        const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
        const record=specifier=>{
          if(!specifier||specifier.startsWith('.')||specifier.startsWith('/')||isBuiltin(specifier)||specifier.startsWith('@renderer'))return;
          references.add(dependencyName(specifier));
        };
        const visit=node=>{
          if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteral(node.moduleSpecifier))record(node.moduleSpecifier.text);
          if(ts.isCallExpression(node)&&(node.expression.kind===ts.SyntaxKind.ImportKeyword||node.expression.getText(source)==='require')&&node.arguments[0]&&ts.isStringLiteral(node.arguments[0]))record(node.arguments[0].text);
          ts.forEachChild(node,visit);
        };visit(source);
      }
    };for(const folder of roots)walk(folder);
    references.delete(item.config.name);
    const runtime={...item.config.dependencies,...item.config.peerDependencies,...item.config.optionalDependencies};
    const declared={...runtime,...item.config.devDependencies};
    const missing=[...references].filter(name=>!declared[name]);
    const unused=Object.keys(item.config.dependencies??{}).filter(name=>!references.has(name));
    return {name:item.config.name,missing,unused,references:[...references].sort()};
  }
  verify(names){
    const reports=this.graph.ordered(names).map(item=>this.scan(item));
    for(const report of reports){
      console.log(`${report.name}: ${report.missing.length?'MISSING '+report.missing.join(', '):'declared imports OK'}${report.unused.length?'; unused candidates: '+report.unused.join(', '):''}`);
    }
    if(reports.some(report=>report.missing.length))throw new Error('There are undeclared package imports.');
    return reports;
  }
}
