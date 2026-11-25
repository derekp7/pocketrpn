/* palice/boot.js - browser form of palice/js/src/boot.js
   (port of main.c (vm_boot startup code)).

   Wrapped in an IIFE with require/module shims so the CommonJS sources load
   as plain <script> tags with no build step; exports publish on window.Pal.
   require() resolves lazily from window.Pal, so the one cross-module edge
   that is not load-order (vm.js's inline require of exec.js) works as-is.
   Do not edit the ported body here without mirroring the decision in the
   merge plan (tools/pocketrpn-palice-merge-plan.md, section 5). */
'use strict';
(function (require, module) {
const STARTUP_CODE =
    '{ type _TYPE_INT == } @int? store\n'
    + '{ type _TYPE_FLOAT == } @float? store\n'
    + '{ type _TYPE_STRING == } @string? store\n'
    + '{ type _TYPE_ARRAY == } @array? store\n'
    + '{ -1 * } @neg store\n'
    + '{\n'
    + '  curdict newdict setdict @_while_parent_dictionary store @_while_target setlabel @_while_target store @_while_condition setlabel @_while_condition store\n'
    + '  {\n'
    + '    {\n'
    + '    {\n'
    + '      {\n'
    + '        {\n'
    + '          {\n'
    + '            { _while_condition }\n'
    + '            { _while_target }\n'
    + '            { @_while_break return2 } ifelse\n'
    + '          } @_while_continue exec2 } @_while_mainloop exec2 L } @L setlabel @L store\n'
    + '      _while_parent_dictionary setdict\n'
    + '      L\n'
    + '      popdict popdict\n'
    + '    } exec\n'
    + '    popdict popdict\n'
    + '    return\n'
    + '    } @_while_dummy exec2\n'
    + '  } @_while_break exec2\n'
    + '  popdict popdict\n'
    + '} @_while_outer setlabel @while store\n'
    + '{ @_while_break return2 } @break store\n'
    + '{ @_while_continue return2 } @continue store\n'
    + '{\n'
    + '    rot exec rot rot ?: @_if_target exec2\n'
    + '} @ifelse setlabel @ifelse store\n'
    + '{\n'
    + '   { } rot exec rot rot ?: @_if_target exec2\n'
    + '} @if setlabel @if store\n'
    + '{\n'
    + '    rot dup 4 -2 roll set\n'
    + '} @cset store\n'
    + '{\n'
    + 'newdict setdict @in_array store\n'
    + 'in_array len @c store\n'
    + '0 @i store\n'
    + 'newdict\n'
    + '{ i c < }\n'
    + '{ in_array i get  i 1 + @i store in_array i get swap cset i 1 + @i store }\n'
    + 'while\n'
    + 'popdict\n'
    + '} @todict store\n'
    ;

module.exports = { STARTUP_CODE };

    window.Pal['boot'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
