// Keeps database credentials out of process argv/logs. Returns a connection
// string without the password plus an env object carrying PGPASSWORD.
export function postgresConnection(dbUrl) {
  if (!dbUrl) throw new Error('Database URL is required.')
  const url = new URL(dbUrl)
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('Database URL must use the postgres:// or postgresql:// scheme.')
  }
  const password = decodeURIComponent(url.password)
  url.password = ''
  const env = { ...process.env }
  if (password) env.PGPASSWORD = password
  return { connectionString: url.toString(), env }
}
