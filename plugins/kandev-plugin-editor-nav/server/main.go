// Command kandev-plugin-editor-nav: back and previous-file buttons for Kandev's file
// editor. Everything happens in the browser (ui/bundle.js); this process only
// satisfies Kandev's plugin runtime, which every plugin needs.
package main

import (
	"log"

	"github.com/kdlbs/kandev/pluginsdk"
)

type navPlugin struct {
	pluginsdk.UnimplementedPlugin
}

var _ pluginsdk.Plugin = (*navPlugin)(nil)

func main() {
	log.Printf("editor-nav: ready")
	pluginsdk.Serve(&navPlugin{})
}
