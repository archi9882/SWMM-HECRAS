"""打包後的程式從這裡開始。直接打包 app/__main__.py 的話，它會找不到旁邊的檔案。"""

import sys

from app.__main__ import main

sys.exit(main())
