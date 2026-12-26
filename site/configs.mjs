import { mountLibrary } from '../dist/render/library.js'
import { readCatalog } from '../dist/core/catalog.js'

mountLibrary(document.querySelector('main'), readCatalog(INDEX, false))
