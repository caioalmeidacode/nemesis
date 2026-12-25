package web

import (
	"embed"
	"io/fs"
)

//go:embed app.css app.js fonts house.css icons.js img index.html logo.js
var raw embed.FS

var Files fs.FS = stampedFS{raw}
