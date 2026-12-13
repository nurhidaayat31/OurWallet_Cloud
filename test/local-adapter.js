export function localAdapter(database) {
 return { async exec(sql,args=[]) { const statement=database.prepare(sql); const rows=statement.all(...args); return {rows,affected: Number(database.prepare('SELECT changes() AS n').get().n)}; } };
}
